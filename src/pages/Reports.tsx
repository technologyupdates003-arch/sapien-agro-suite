import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Download, FileText, TrendingUp, Package, CreditCard } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money, qty, dateShort } from "@/lib/format";

type Tab = "sales" | "inventory" | "credit";

export default function Reports() {
  const [tab, setTab] = useState<Tab>("sales");
  const [from, setFrom] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));

  const [sales, setSales] = useState<any[]>([]);
  const [stock, setStock] = useState<any[]>([]);
  const [credit, setCredit] = useState<any[]>([]);

  useEffect(() => {
    const start = new Date(from + "T00:00:00").toISOString();
    const end = new Date(to + "T23:59:59").toISOString();
    (async () => {
      if (tab === "sales") {
        const { data } = await supabase
          .from("sales")
          .select("id,receipt_no,total,amount_paid,balance_due,sale_type,payment_status,created_at,customers(name)")
          .gte("created_at", start).lte("created_at", end)
          .order("created_at", { ascending: false }).limit(500);
        setSales(data ?? []);
      } else if (tab === "inventory") {
        const { data } = await supabase
          .from("product_stock")
          .select("quantity,product:products(name,sku,unit,cost_price,selling_price,reorder_level),branch:branches(name)");
        setStock(data ?? []);
      } else {
        const { data } = await supabase
          .from("customers")
          .select("id,name,phone,credit_limit,current_balance")
          .gt("current_balance", 0)
          .order("current_balance", { ascending: false });
        setCredit(data ?? []);
      }
    })();
  }, [tab, from, to]);

  const download = () => {
    let rows: any[] = [];
    let name = "";
    if (tab === "sales") {
      name = "sales-report";
      rows = sales.map((s) => ({
        Receipt: s.receipt_no,
        Date: new Date(s.created_at).toISOString(),
        Customer: s.customers?.name ?? "",
        Type: s.sale_type,
        Status: s.payment_status,
        Total: s.total,
        Paid: s.amount_paid,
        Balance: s.balance_due,
      }));
    } else if (tab === "inventory") {
      name = "inventory-report";
      rows = stock.map((r) => ({
        Product: r.product?.name,
        SKU: r.product?.sku ?? "",
        Branch: r.branch?.name,
        Unit: r.product?.unit,
        Quantity: r.quantity,
        Cost: r.product?.cost_price,
        Price: r.product?.selling_price,
        StockValue: Number(r.quantity) * Number(r.product?.cost_price ?? 0),
      }));
    } else {
      name = "credit-report";
      rows = credit.map((c) => ({
        Customer: c.name,
        Phone: c.phone ?? "",
        CreditLimit: c.credit_limit,
        Balance: c.current_balance,
      }));
    }
    const headers = Object.keys(rows[0] ?? { info: "no data" });
    const csv = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${name}-${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const totalSales = sales.reduce((s, r) => s + Number(r.total), 0);
  const totalPaid = sales.reduce((s, r) => s + Number(r.amount_paid), 0);
  const stockValue = stock.reduce((s, r) => s + Number(r.quantity) * Number(r.product?.cost_price ?? 0), 0);
  const totalCredit = credit.reduce((s, r) => s + Number(r.current_balance), 0);

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title="Reports"
        subtitle="Sales, inventory and credit analytics"
        actions={
          <button onClick={download} className="neu-btn px-4 py-2 flex items-center gap-2 text-sm">
            <Download className="h-4 w-4" /> Export CSV
          </button>
        }
      />

      <div className="flex flex-wrap gap-3 mb-6">
        {([
          { key: "sales", label: "Sales", icon: TrendingUp },
          { key: "inventory", label: "Inventory", icon: Package },
          { key: "credit", label: "Credit", icon: CreditCard },
        ] as { key: Tab; label: string; icon: any }[]).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl text-sm flex items-center gap-2 transition ${
              tab === t.key ? "neu-primary text-primary-foreground" : "neu-btn"
            }`}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
        {tab === "sales" && (
          <div className="ml-auto flex gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="neu-input px-3 py-2 text-sm" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="neu-input px-3 py-2 text-sm" />
          </div>
        )}
      </div>

      {tab === "sales" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <Stat label="Transactions" value={String(sales.length)} />
            <Stat label="Revenue" value={money(totalSales)} />
            <Stat label="Collected" value={money(totalPaid)} />
            <Stat label="Outstanding" value={money(totalSales - totalPaid)} />
          </div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="neu p-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 px-3">Receipt</th>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Customer</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Total</th>
                  <th className="py-2 px-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {sales.length === 0 && (
                  <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">
                    <FileText className="h-6 w-6 mx-auto mb-2 opacity-50" />
                    No sales in this range
                  </td></tr>
                )}
                {sales.map((s) => (
                  <tr key={s.id} className="border-b border-border/50 hover:bg-muted/30">
                    <td className="py-2 px-3 font-medium">{s.receipt_no}</td>
                    <td className="py-2 px-3">{dateShort(s.created_at)}</td>
                    <td className="py-2 px-3">{s.customers?.name ?? "—"}</td>
                    <td className="py-2 px-3 capitalize">{s.sale_type}</td>
                    <td className="py-2 px-3 capitalize">{s.payment_status}</td>
                    <td className="py-2 px-3 text-right">{money(s.total)}</td>
                    <td className="py-2 px-3 text-right">{money(s.balance_due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </motion.div>
        </>
      )}

      {tab === "inventory" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
            <Stat label="SKUs Tracked" value={String(stock.length)} />
            <Stat label="Total Units" value={qty(stock.reduce((s, r) => s + Number(r.quantity), 0))} />
            <Stat label="Stock Value (cost)" value={money(stockValue)} />
          </div>
          <div className="neu p-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 px-3">Product</th>
                  <th className="py-2 px-3">Branch</th>
                  <th className="py-2 px-3 text-right">Qty</th>
                  <th className="py-2 px-3 text-right">Cost</th>
                  <th className="py-2 px-3 text-right">Price</th>
                  <th className="py-2 px-3 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((r, i) => (
                  <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                    <td className="py-2 px-3">
                      <div className="font-medium">{r.product?.name}</div>
                      <div className="text-xs text-muted-foreground">{r.product?.sku ?? "—"} · {r.product?.unit}</div>
                    </td>
                    <td className="py-2 px-3">{r.branch?.name}</td>
                    <td className={`py-2 px-3 text-right ${Number(r.quantity) <= Number(r.product?.reorder_level ?? 0) ? "text-[color:var(--warning)] font-semibold" : ""}`}>
                      {qty(r.quantity)}
                    </td>
                    <td className="py-2 px-3 text-right">{money(r.product?.cost_price)}</td>
                    <td className="py-2 px-3 text-right">{money(r.product?.selling_price)}</td>
                    <td className="py-2 px-3 text-right">{money(Number(r.quantity) * Number(r.product?.cost_price ?? 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "credit" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
            <Stat label="Debtors" value={String(credit.length)} />
            <Stat label="Total Owed" value={money(totalCredit)} />
            <Stat label="Avg Balance" value={money(credit.length ? totalCredit / credit.length : 0)} />
          </div>
          <div className="neu p-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 px-3">Customer</th>
                  <th className="py-2 px-3">Phone</th>
                  <th className="py-2 px-3 text-right">Limit</th>
                  <th className="py-2 px-3 text-right">Balance</th>
                  <th className="py-2 px-3 text-right">% Used</th>
                </tr>
              </thead>
              <tbody>
                {credit.length === 0 && (
                  <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No outstanding credit</td></tr>
                )}
                {credit.map((c) => {
                  const used = Number(c.credit_limit) > 0 ? (Number(c.current_balance) / Number(c.credit_limit)) * 100 : 0;
                  return (
                    <tr key={c.id} className="border-b border-border/50 hover:bg-muted/30">
                      <td className="py-2 px-3 font-medium">{c.name}</td>
                      <td className="py-2 px-3">{c.phone ?? "—"}</td>
                      <td className="py-2 px-3 text-right">{money(c.credit_limit)}</td>
                      <td className="py-2 px-3 text-right font-semibold">{money(c.current_balance)}</td>
                      <td className={`py-2 px-3 text-right ${used > 80 ? "text-[color:var(--warning)]" : ""}`}>
                        {used.toFixed(0)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="neu p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-bold mt-1">{value}</div>
    </div>
  );
}
