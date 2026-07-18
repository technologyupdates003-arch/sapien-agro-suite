import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ClipboardList, Plus, X, Trash2, PackageCheck, FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money, qty, dateShort } from "@/lib/format";
import { useAuth } from "@/lib/auth";

type Status = "draft" | "ordered" | "partially_received" | "received" | "cancelled";

interface PO {
  id: string;
  order_no: string;
  status: Status;
  order_date: string;
  expected_date: string | null;
  received_date: string | null;
  payment_type: string | null;
  payment_period: number | null;
  due_date: string | null;
  subtotal: number;
  tax: number;
  total: number;
  notes: string | null;
  suppliers: { name: string };
  branches: { name: string };
  purchase_order_items: POItem[];
}

interface POItem {
  id: string;
  product_id: string;
  quantity: number;
  unit_cost: number;
  received_qty: number;
  subtotal: number;
  products: { name: string; unit: string };
}

interface Line {
  key: string;
  product_id: string;
  quantity: string;
  unit_cost: string;
}

const STATUS_COLORS: Record<Status, string> = {
  draft: "text-muted-foreground",
  ordered: "text-primary",
  partially_received: "text-[color:var(--warning)]",
  received: "text-[color:var(--success)]",
  cancelled: "text-destructive",
};

export default function Purchases() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(["admin", "super_admin", "manager"]);
  const qc = useQueryClient();
  const [openForm, setOpenForm] = useState(false);
  const [openReceive, setOpenReceive] = useState<PO | null>(null);

  const [supplierId, setSupplierId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [paymentType, setPaymentType] = useState<'paid_on_delivery' | 'credit'>('paid_on_delivery');
  const [paymentPeriod, setPaymentPeriod] = useState('0');
  const [dueDate, setDueDate] = useState('');
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([]);

  const { data: pos = [], isLoading } = useQuery<PO[]>({
    queryKey: ["purchase_orders"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("*, suppliers(name), branches(name), purchase_order_items(*, products(name,unit))")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as PO[]) ?? [];
    },
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("suppliers").select("id,name").eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("branches").select("id,name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products_purchase"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id,name,unit,cost_price").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const linesTotal = useMemo(
    () => lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0), 0),
    [lines],
  );

  const resetForm = () => {
    setSupplierId(""); setBranchId(""); setPaymentType('paid_on_delivery'); setPaymentPeriod('0'); setDueDate(''); setExpected(""); setNotes(""); setLines([]);
  };

  const create = useMutation({
    mutationFn: async () => {
      if (!supplierId || !branchId) throw new Error("Supplier and branch required");
      const valid = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
      if (!valid.length) throw new Error("Add at least one line");

      const subtotal = valid.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_cost), 0);
      const order_no = `PO-${Date.now().toString().slice(-8)}`;

      const due_date_value = paymentType === 'credit'
        ? dueDate || (Number(paymentPeriod) > 0 ? new Date(Date.now() + Number(paymentPeriod) * 86400000).toISOString().slice(0, 10) : null)
        : null;

      if (paymentType === 'credit' && !due_date_value) {
        throw new Error("Credit purchases require a payment period or due date");
      }

      const { data: po, error: e1 } = await supabase
        .from("purchase_orders")
        .insert({
          order_no,
          supplier_id: supplierId,
          branch_id: branchId,
          payment_type: paymentType,
          payment_period: paymentType === 'credit' ? Number(paymentPeriod) || null : null,
          due_date: due_date_value,
          expected_date: expected || null,
          notes: notes || null,
          status: "ordered",
          subtotal, tax: 0, total: subtotal,
        })
        .select("id")
        .single();
      if (e1) throw e1;

      const items = valid.map((l) => ({
        purchase_order_id: po!.id,
        product_id: l.product_id,
        quantity: Number(l.quantity),
        unit_cost: Number(l.unit_cost),
        subtotal: Number(l.quantity) * Number(l.unit_cost),
      }));
      const { error: e2 } = await supabase.from("purchase_order_items").insert(items);
      if (e2) throw e2;
    },
    onSuccess: () => {
      toast.success("Purchase order created");
      qc.invalidateQueries({ queryKey: ["purchase_orders"] });
      setOpenForm(false);
      resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const receive = useMutation({
    mutationFn: async (po: PO) => {
      // For each item, apply purchase stock movement for outstanding qty, then update received_qty
      for (const it of po.purchase_order_items) {
        const outstanding = Number(it.quantity) - Number(it.received_qty);
        if (outstanding <= 0) continue;
        const { error: mErr } = await supabase.rpc("apply_stock_movement", {
          _product_id: it.product_id,
          _branch_id: (po as unknown as { branch_id: string }).branch_id ?? "",
          _movement_type: "purchase",
          _quantity: outstanding,
          _unit_cost: it.unit_cost,
          _reference: po.order_no,
        });
        if (mErr) throw mErr;
        const { error: uErr } = await supabase
          .from("purchase_order_items")
          .update({ received_qty: Number(it.quantity) })
          .eq("id", it.id);
        if (uErr) throw uErr;
      }
      const { error } = await supabase
        .from("purchase_orders")
        .update({ status: "received", received_date: new Date().toISOString().slice(0, 10) })
        .eq("id", po.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Stock received");
      qc.invalidateQueries({ queryKey: ["purchase_orders"] });
      qc.invalidateQueries({ queryKey: ["product_stock_full"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["stock_movements"] });
      setOpenReceive(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cancel = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("purchase_orders").update({ status: "cancelled" }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("PO cancelled");
      qc.invalidateQueries({ queryKey: ["purchase_orders"] });
    },
  });

  // We need branch_id on PO for receiving — refetch shape includes it via .* select
  // The row already contains branch_id even without it being in the interface. Cast below.

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title="Purchase Orders"
        subtitle="Order stock from suppliers, receive into inventory"
        actions={
          canManage && (
            <button
              className="neu-pressable neu-primary px-4 py-2 flex items-center gap-2 text-sm font-medium"
              onClick={() => setOpenForm(true)}
            >
              <Plus className="h-4 w-4" /> New PO
            </button>
          )
        }
      />

      {isLoading ? (
        <div className="neu p-8 text-center text-muted-foreground">Loading…</div>
      ) : pos.length === 0 ? (
        <div className="neu p-10 text-center">
          <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
          <div className="text-muted-foreground">No purchase orders yet.</div>
        </div>
      ) : (
        <div className="space-y-3">
          {pos.map((po) => (
            <motion.div key={po.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="neu p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <div className="flex items-center gap-3">
                    <div className="neu-inset-sm w-10 h-10 rounded-xl flex items-center justify-center">
                      <FileText className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <div className="font-semibold">{po.order_no}</div>
                      <div className="text-xs text-muted-foreground">
                        {po.suppliers?.name} • {po.branches?.name} • {dateShort(po.order_date)}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-semibold uppercase tracking-wider ${STATUS_COLORS[po.status]}`}>
                    {po.status.replace("_", " ")}
                  </span>
                  <span className="text-lg font-bold">{money(po.total)}</span>
                  {canManage && po.status === "ordered" && (
                    <>
                      <button
                        className="neu-pressable neu-primary px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium"
                        onClick={() => setOpenReceive(po)}
                      >
                        <PackageCheck className="h-3.5 w-3.5" /> Receive
                      </button>
                      <button
                        className="neu-pressable p-2 text-destructive"
                        onClick={() => confirm("Cancel this PO?") && cancel.mutate(po.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="neu-inset-sm p-3 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="text-left py-1">Product</th>
                      <th className="text-right py-1">Qty</th>
                      <th className="text-right py-1">Unit cost</th>
                      <th className="text-right py-1">Received</th>
                      <th className="text-right py-1">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {po.purchase_order_items.map((it) => (
                      <tr key={it.id} className="border-t border-border/40">
                        <td className="py-1.5">{it.products?.name}</td>
                        <td className="py-1.5 text-right">{qty(it.quantity)} {it.products?.unit}</td>
                        <td className="py-1.5 text-right">{money(it.unit_cost)}</td>
                        <td className="py-1.5 text-right">{qty(it.received_qty)}</td>
                        <td className="py-1.5 text-right font-medium">{money(it.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Create PO */}
      {openForm && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold">New purchase order</h2>
              <button onClick={() => { setOpenForm(false); resetForm(); }} className="neu-pressable p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Supplier *</label>
                  <select required className="neu-input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">— Select —</option>
                    {suppliers.map((s: { id: string; name: string }) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Branch *</label>
                  <select required className="neu-input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                    <option value="">— Select —</option>
                    {branches.map((b: { id: string; name: string }) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Expected date</label>
                  <input type="date" className="neu-input" value={expected} onChange={(e) => setExpected(e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Payment terms</label>
                  <select className="neu-input" value={paymentType} onChange={(e) => setPaymentType(e.target.value as 'paid_on_delivery' | 'credit')}>
                    <option value="paid_on_delivery">Paid on delivery</option>
                    <option value="credit">Purchase on credit</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Payment period (days)</label>
                  <input type="number" min="0" className="neu-input" value={paymentPeriod} onChange={(e) => setPaymentPeriod(e.target.value)} disabled={paymentType !== 'credit'} />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Due date</label>
                  <input type="date" className="neu-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={paymentType !== 'credit'} />
                </div>
              </div>

              <div className="neu-inset-sm p-3">
                <div className="flex items-center justify-between mb-3">
                  <div className="font-semibold text-sm">Order lines</div>
                  <button
                    type="button"
                    className="neu-pressable px-3 py-1.5 text-xs flex items-center gap-1.5"
                    onClick={() => setLines([...lines, { key: crypto.randomUUID(), product_id: "", quantity: "", unit_cost: "" }])}
                  >
                    <Plus className="h-3 w-3" /> Add line
                  </button>
                </div>
                {lines.length === 0 && (
                  <div className="text-xs text-muted-foreground text-center py-4">No lines added.</div>
                )}
                <div className="space-y-2">
                  {lines.map((l, i) => (
                    <div key={l.key} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        className="neu-input col-span-5 text-xs"
                        value={l.product_id}
                        onChange={(e) => {
                          const prod = products.find((p: { id: string; cost_price: number }) => p.id === e.target.value) as
                            | { id: string; cost_price: number } | undefined;
                          const copy = [...lines];
                          copy[i] = { ...l, product_id: e.target.value, unit_cost: prod ? String(prod.cost_price) : l.unit_cost };
                          setLines(copy);
                        }}
                      >
                        <option value="">— Product —</option>
                        {products.map((p: { id: string; name: string; unit: string }) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
                        ))}
                      </select>
                      <input
                        className="neu-input col-span-2 text-xs" type="number" step="0.001" placeholder="Qty"
                        value={l.quantity}
                        onChange={(e) => { const c = [...lines]; c[i] = { ...l, quantity: e.target.value }; setLines(c); }}
                      />
                      <input
                        className="neu-input col-span-3 text-xs" type="number" step="0.01" placeholder="Unit cost"
                        value={l.unit_cost}
                        onChange={(e) => { const c = [...lines]; c[i] = { ...l, unit_cost: e.target.value }; setLines(c); }}
                      />
                      <div className="col-span-1 text-right text-xs font-medium">
                        {money((Number(l.quantity) || 0) * (Number(l.unit_cost) || 0))}
                      </div>
                      <button type="button" className="col-span-1 neu-pressable p-1.5 text-destructive"
                        onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end pt-3 border-t border-border/40 mt-3">
                  <div className="text-sm">
                    <span className="text-muted-foreground mr-2">Total:</span>
                    <span className="font-bold text-lg">{money(linesTotal)}</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notes</label>
                <textarea className="neu-input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setOpenForm(false); resetForm(); }}
                  className="neu-pressable px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={create.isPending}
                  className="neu-pressable neu-primary px-4 py-2 text-sm font-medium">
                  {create.isPending ? "Creating…" : "Create PO"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Receive PO */}
      {openReceive && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-lg p-6">
            <h2 className="text-xl font-bold mb-2">Receive {openReceive.order_no}</h2>
            <p className="text-sm text-muted-foreground mb-4">
              This will add all outstanding quantities into stock at {openReceive.branches?.name} and close the PO.
            </p>
            <div className="flex justify-end gap-2">
              <button className="neu-pressable px-4 py-2 text-sm" onClick={() => setOpenReceive(null)}>Cancel</button>
              <button
                className="neu-pressable neu-primary px-4 py-2 text-sm font-medium"
                disabled={receive.isPending}
                onClick={() => receive.mutate(openReceive)}
              >
                {receive.isPending ? "Receiving…" : "Confirm receive"}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
