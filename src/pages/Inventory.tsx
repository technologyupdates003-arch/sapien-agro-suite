import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Boxes, ArrowUpRight, ArrowDownRight, Sliders, X, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money, qty, dateTime } from "@/lib/format";
import { useAuth } from "@/lib/auth";

type MovementType =
  | "purchase" | "sale" | "adjustment" | "transfer_in" | "transfer_out"
  | "return" | "expiry" | "damage" | "opening";

interface StockRow {
  id: string;
  product_id: string;
  branch_id: string;
  quantity: number;
  products: { name: string; sku: string | null; unit: string; cost_price: number; selling_price: number; reorder_level: number };
  branches: { name: string };
}

interface Movement {
  id: string;
  movement_type: MovementType;
  quantity: number;
  unit_cost: number | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
  products: { name: string; unit: string };
  branches: { name: string };
}

const INBOUND: MovementType[] = ["purchase", "return", "transfer_in", "opening"];

export default function Inventory() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(["admin", "super_admin", "manager"]);
  const qc = useQueryClient();
  const [tab, setTab] = useState<"stock" | "movements">("stock");
  const [openAdj, setOpenAdj] = useState(false);
  const [adj, setAdj] = useState({ product_id: "", branch_id: "", quantity: "", notes: "" });

  const { data: stock = [], isLoading: loadingStock } = useQuery<StockRow[]>({
    queryKey: ["product_stock_full"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_stock")
        .select("*, products(name,sku,unit,cost_price,selling_price,reorder_level), branches(name)")
        .order("id");
      if (error) throw error;
      return (data as unknown as StockRow[]) ?? [];
    },
  });

  const { data: movements = [], isLoading: loadingMov } = useQuery<Movement[]>({
    queryKey: ["stock_movements"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*, products(name,unit), branches(name)")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data as unknown as Movement[]) ?? [];
    },
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id,name,unit").order("name");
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

  const totals = useMemo(() => {
    const stockValue = stock.reduce((s, r) => s + r.quantity * Number(r.products?.cost_price ?? 0), 0);
    const retailValue = stock.reduce((s, r) => s + r.quantity * Number(r.products?.selling_price ?? 0), 0);
    const lowCount = stock.filter((r) => r.quantity <= Number(r.products?.reorder_level ?? 0)).length;
    return { stockValue, retailValue, lowCount, skus: stock.length };
  }, [stock]);

  const submitAdj = useMutation({
    mutationFn: async () => {
      const q = Number(adj.quantity);
      if (!adj.product_id || !adj.branch_id || !q) throw new Error("Fill all fields");
      const { error } = await supabase.rpc("apply_stock_movement", {
        _product_id: adj.product_id,
        _branch_id: adj.branch_id,
        _movement_type: "adjustment",
        _quantity: q,
        _unit_cost: null,
        _reference: "manual",
        _notes: adj.notes || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Adjustment recorded");
      qc.invalidateQueries({ queryKey: ["product_stock_full"] });
      qc.invalidateQueries({ queryKey: ["stock_movements"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      setOpenAdj(false);
      setAdj({ product_id: "", branch_id: "", quantity: "", notes: "" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title="Inventory"
        subtitle="Stock on hand, movements and adjustments"
        actions={
          canManage && (
            <button
              className="neu-pressable neu-primary px-4 py-2 flex items-center gap-2 text-sm font-medium"
              onClick={() => setOpenAdj(true)}
            >
              <Sliders className="h-4 w-4" /> New adjustment
            </button>
          )
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard label="Stock value (cost)" value={money(totals.stockValue)} icon={Boxes} />
        <StatCard label="Retail value" value={money(totals.retailValue)} icon={ArrowUpRight} />
        <StatCard label="SKUs tracked" value={String(totals.skus)} icon={Boxes} />
        <StatCard label="Low stock" value={String(totals.lowCount)} icon={AlertTriangle} tone="warning" />
      </div>

      <div className="neu p-1.5 inline-flex mb-4">
        {(["stock", "movements"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 text-sm font-medium rounded-lg transition ${
              tab === t ? "neu-inset-sm text-primary" : "text-muted-foreground"
            }`}
          >
            {t === "stock" ? "On hand" : "Movement log"}
          </button>
        ))}
      </div>

      {tab === "stock" ? (
        <div className="neu p-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="p-3">Product</th>
                <th className="p-3">Branch</th>
                <th className="p-3 text-right">On hand</th>
                <th className="p-3 text-right">Reorder</th>
                <th className="p-3 text-right">Value (cost)</th>
              </tr>
            </thead>
            <tbody>
              {loadingStock && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
              {stock.map((r) => {
                const low = r.quantity <= Number(r.products?.reorder_level ?? 0);
                return (
                  <tr key={r.id} className="border-t border-border/50">
                    <td className="p-3">
                      <div className="font-medium">{r.products?.name}</div>
                      <div className="text-xs text-muted-foreground">{r.products?.sku ?? "—"}</div>
                    </td>
                    <td className="p-3">{r.branches?.name}</td>
                    <td className="p-3 text-right">
                      <span className={low ? "text-[color:var(--warning)] font-semibold" : "font-medium"}>
                        {qty(r.quantity)} {r.products?.unit}
                      </span>
                    </td>
                    <td className="p-3 text-right text-muted-foreground">{qty(r.products?.reorder_level)}</td>
                    <td className="p-3 text-right">{money(r.quantity * Number(r.products?.cost_price ?? 0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="neu p-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="p-3">When</th>
                <th className="p-3">Product</th>
                <th className="p-3">Branch</th>
                <th className="p-3">Type</th>
                <th className="p-3 text-right">Qty</th>
                <th className="p-3">Reference</th>
              </tr>
            </thead>
            <tbody>
              {loadingMov && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
              {!loadingMov && movements.length === 0 && (
                <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No movements yet.</td></tr>
              )}
              {movements.map((m) => {
                const inbound = INBOUND.includes(m.movement_type) || (m.movement_type === "adjustment" && m.quantity > 0);
                return (
                  <tr key={m.id} className="border-t border-border/50">
                    <td className="p-3 text-xs text-muted-foreground">{dateTime(m.created_at)}</td>
                    <td className="p-3 font-medium">{m.products?.name}</td>
                    <td className="p-3">{m.branches?.name}</td>
                    <td className="p-3">
                      <span className="neu-inset-sm px-2 py-1 text-xs capitalize">
                        {m.movement_type.replace("_", " ")}
                      </span>
                    </td>
                    <td className={`p-3 text-right font-medium ${inbound ? "text-[color:var(--success)]" : "text-destructive"}`}>
                      <span className="inline-flex items-center gap-1">
                        {inbound ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                        {qty(Math.abs(m.quantity))} {m.products?.unit}
                      </span>
                    </td>
                    <td className="p-3 text-xs text-muted-foreground">{m.reference ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {openAdj && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold">Stock adjustment</h2>
              <button onClick={() => setOpenAdj(false)} className="neu-pressable p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); submitAdj.mutate(); }} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Product</label>
                <select required className="neu-input" value={adj.product_id}
                  onChange={(e) => setAdj({ ...adj, product_id: e.target.value })}>
                  <option value="">— Select —</option>
                  {products.map((p: { id: string; name: string; unit: string }) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Branch</label>
                <select required className="neu-input" value={adj.branch_id}
                  onChange={(e) => setAdj({ ...adj, branch_id: e.target.value })}>
                  <option value="">— Select —</option>
                  {branches.map((b: { id: string; name: string }) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Quantity (use negative to decrease)
                </label>
                <input required type="number" step="0.001" className="neu-input" value={adj.quantity}
                  onChange={(e) => setAdj({ ...adj, quantity: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notes</label>
                <textarea className="neu-input min-h-[70px]" value={adj.notes}
                  onChange={(e) => setAdj({ ...adj, notes: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOpenAdj(false)}
                  className="neu-pressable px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={submitAdj.isPending}
                  className="neu-pressable neu-primary px-4 py-2 text-sm font-medium">
                  {submitAdj.isPending ? "Saving…" : "Apply"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: string; icon: React.ComponentType<{ className?: string }>; tone?: "warning" }) {
  return (
    <div className="neu p-5">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${
        tone === "warning"
          ? "bg-[color-mix(in_oklab,var(--warning)_25%,transparent)] text-[color:var(--warning)]"
          : "neu-primary"
      }`}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="text-2xl font-bold tracking-tight">{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </div>
  );
}
