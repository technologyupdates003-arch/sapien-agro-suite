import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Receipt, Search, User, Eye, X, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { ReceiptPrint } from "@/components/ReceiptPrint";
import { money, qty, dateTime } from "@/lib/format";

interface SaleRow {
  id: string;
  receipt_no: string;
  total: number;
  amount_paid: number;
  balance_due: number;
  sale_type: "cash" | "credit";
  payment_status: "paid" | "partial" | "credit" | "void";
  created_at: string;
  customers: { name: string } | null;
  branches: { name: string } | null;
  sale_items: { product_name: string; quantity: number; unit_price: number; subtotal: number }[];
  payments: { method: string; amount: number; reference: string | null }[];
}

const STATUS: Record<string, string> = {
  paid: "text-[color:var(--success)]",
  partial: "text-[color:var(--warning)]",
  credit: "text-destructive",
  void: "text-muted-foreground",
};

export default function Sales() {
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<SaleRow | null>(null);

  const { data: sales = [], isLoading } = useQuery<SaleRow[]>({
    queryKey: ["sales"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales")
        .select("*, customers(name), branches(name), sale_items(product_name,quantity,unit_price,subtotal), payments(method,amount,reference)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data as unknown as SaleRow[]) ?? [];
    },
  });

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return sales;
    return sales.filter(
      (x) => x.receipt_no.toLowerCase().includes(s) || (x.customers?.name ?? "").toLowerCase().includes(s),
    );
  }, [sales, search]);

  const totals = useMemo(() => ({
    count: sales.length,
    revenue: sales.reduce((s, r) => s + Number(r.total), 0),
    credit: sales.reduce((s, r) => s + Number(r.balance_due), 0),
  }), [sales]);

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Sales" subtitle="Recent sales, receipts and payment status" />

      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard label="Total sales" value={String(totals.count)} />
        <StatCard label="Revenue" value={money(totals.revenue)} />
        <StatCard label="Outstanding credit" value={money(totals.credit)} />
      </div>

      <div className="neu p-4 mb-4">
        <div className="neu-inset-sm flex items-center gap-2 px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by receipt or customer…"
            className="flex-1 bg-transparent outline-none text-sm" />
        </div>
      </div>

      <div className="neu p-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
              <th className="p-3">Receipt</th>
              <th className="p-3">When</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Type</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3 text-right">Due</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
            {!isLoading && filtered.length === 0 && (
              <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No sales yet.</td></tr>
            )}
            {filtered.map((s) => (
              <tr key={s.id} className="border-t border-border/50">
                <td className="p-3 font-mono text-xs">{s.receipt_no}</td>
                <td className="p-3 text-xs">{dateTime(s.created_at)}</td>
                <td className="p-3">{s.customers?.name ?? "Walk-in"}</td>
                <td className="p-3 capitalize">{s.sale_type}</td>
                <td className={`p-3 text-xs font-semibold uppercase ${STATUS[s.payment_status]}`}>{s.payment_status}</td>
                <td className="p-3 text-right font-bold">{money(s.total)}</td>
                <td className="p-3 text-right text-[color:var(--warning)]">{money(s.balance_due)}</td>
                <td className="p-3">
                  <button className="neu-pressable p-2" onClick={() => setDetail(s)}>
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="flex items-center gap-2 text-primary text-sm">
                  <Receipt className="h-4 w-4" /> {detail.receipt_no}
                </div>
                <div className="text-xs text-muted-foreground">{dateTime(detail.created_at)}</div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => window.print()} className="neu-pressable px-3 py-2 text-xs flex items-center gap-1.5">
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
                <button onClick={() => setDetail(null)} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
              </div>
            </div>


            <div className="neu-inset-sm p-3 mb-3 flex items-center gap-2 text-sm">
              <User className="h-3.5 w-3.5 text-muted-foreground" />
              <span>{detail.customers?.name ?? "Walk-in"}</span>
              <span className="ml-auto text-xs text-muted-foreground">{detail.branches?.name}</span>
            </div>

            <div className="neu-inset-sm p-3 mb-3">
              <div className="text-xs uppercase text-muted-foreground mb-2">Items</div>
              <div className="space-y-1.5">
                {detail.sale_items.map((it, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{it.product_name}</div>
                      <div className="text-xs text-muted-foreground">{qty(it.quantity)} × {money(it.unit_price)}</div>
                    </div>
                    <div className="font-medium">{money(it.subtotal)}</div>
                  </div>
                ))}
              </div>
              <div className="border-t border-border/50 mt-2 pt-2 flex items-center justify-between">
                <span className="font-semibold">Total</span>
                <span className="font-bold text-primary">{money(detail.total)}</span>
              </div>
            </div>

            <div className="neu-inset-sm p-3 mb-2">
              <div className="text-xs uppercase text-muted-foreground mb-2">Payments</div>
              {detail.payments.length === 0 && <div className="text-xs text-muted-foreground">None recorded.</div>}
              {detail.payments.map((p, i) => (
                <div key={i} className="flex items-center justify-between text-sm py-1">
                  <span className="capitalize">{p.method}{p.reference ? ` · ${p.reference}` : ""}</span>
                  <span className="font-medium">{money(p.amount)}</span>
                </div>
              ))}
            </div>

            {detail.balance_due > 0 && (
              <div className="text-sm text-[color:var(--warning)] font-semibold flex items-center justify-between">
                <span>Balance on credit</span><span>{money(detail.balance_due)}</span>
              </div>
            )}
          </motion.div>
          <ReceiptPrint sale={detail} />
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="neu p-5">
      <div className="text-2xl font-bold tracking-tight">{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </div>
  );
}
