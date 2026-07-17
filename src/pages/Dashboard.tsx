import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  DollarSign, TrendingUp, ShoppingBag, Package, AlertTriangle,
  CreditCard, Users, Receipt,
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar,
} from "recharts";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { money } from "@/lib/format";

interface Stats {
  todaySales: number;
  grossProfit: number;
  txns: number;
  avgBasket: number;
  stockValue: number;
  lowStock: number;
  pendingCredits: number;
  activeCustomers: number;
}

export default function Dashboard() {
  const { profile, hasAnyRole, hasRole } = useAuth();
  const isCashierOnly = hasRole("cashier") && !hasAnyRole(["admin", "super_admin", "manager"]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [trend, setTrend] = useState<{ day: string; total: number }[]>([]);
  const [top, setTop] = useState<{ name: string; qty: number }[]>([]);

  useEffect(() => {
    if (isCashierOnly) return;
    (async () => {
      const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
      const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 6); weekAgo.setHours(0, 0, 0, 0);

      const [salesToday, salesWeek, itemsWeek, stock, custs] = await Promise.all([
        supabase.from("sales").select("total,amount_paid,balance_due").gte("created_at", startOfDay.toISOString()),
        supabase.from("sales").select("total,created_at").gte("created_at", weekAgo.toISOString()),
        supabase.from("sale_items").select("product_name,quantity,unit_price,cost_price,created_at").gte("created_at", weekAgo.toISOString()),
        supabase.from("product_stock").select("quantity,product:products(cost_price,reorder_level)"),
        supabase.from("customers").select("id,current_balance"),
      ]);

      const today = salesToday.data ?? [];
      const todayTotal = today.reduce((s, r: any) => s + Number(r.total), 0);
      const items = (itemsWeek.data ?? []) as any[];
      const profit = items
        .filter((i) => new Date(i.created_at) >= startOfDay)
        .reduce((s, i) => s + (Number(i.unit_price) - Number(i.cost_price)) * Number(i.quantity), 0);
      const stockRows = (stock.data ?? []) as any[];
      const stockValue = stockRows.reduce((s, r) => s + Number(r.quantity) * Number(r.product?.cost_price ?? 0), 0);
      const lowStock = stockRows.filter((r) => Number(r.quantity) <= Number(r.product?.reorder_level ?? 0)).length;
      const customers = (custs.data ?? []) as any[];
      const pending = customers.reduce((s, c) => s + Number(c.current_balance ?? 0), 0);

      setStats({
        todaySales: todayTotal,
        grossProfit: profit,
        txns: today.length,
        avgBasket: today.length ? todayTotal / today.length : 0,
        stockValue,
        lowStock,
        pendingCredits: pending,
        activeCustomers: customers.filter((c) => Number(c.current_balance) > 0).length,
      });

      // 7-day trend
      const byDay = new Map<string, number>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
        byDay.set(d.toISOString().slice(0, 10), 0);
      }
      (salesWeek.data ?? []).forEach((r: any) => {
        const key = new Date(r.created_at).toISOString().slice(0, 10);
        byDay.set(key, (byDay.get(key) ?? 0) + Number(r.total));
      });
      setTrend(Array.from(byDay.entries()).map(([day, total]) => ({
        day: new Date(day).toLocaleDateString("en-KE", { weekday: "short" }),
        total,
      })));

      // Top products
      const topMap = new Map<string, number>();
      items.forEach((i) => topMap.set(i.product_name, (topMap.get(i.product_name) ?? 0) + Number(i.quantity)));
      setTop(Array.from(topMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, qty]) => ({ name, qty })));
    })();
  }, []);

  const cards = useMemo(() => [
    { label: "Today's Sales", value: money(stats?.todaySales ?? 0), icon: DollarSign, tone: "primary" },
    { label: "Gross Profit", value: money(stats?.grossProfit ?? 0), icon: TrendingUp, tone: "success" },
    { label: "Transactions", value: String(stats?.txns ?? 0), icon: Receipt, tone: "default" },
    { label: "Average Basket", value: money(stats?.avgBasket ?? 0), icon: ShoppingBag, tone: "default" },
    { label: "Stock Value", value: money(stats?.stockValue ?? 0), icon: Package, tone: "default" },
    { label: "Low Stock", value: String(stats?.lowStock ?? 0), icon: AlertTriangle, tone: "warning" },
    { label: "Pending Credits", value: money(stats?.pendingCredits ?? 0), icon: CreditCard, tone: "default" },
    { label: "Active Debtors", value: String(stats?.activeCustomers ?? 0), icon: Users, tone: "default" },
  ], [stats]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  if (isCashierOnly) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <p className="text-sm text-muted-foreground">{greeting},</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {profile?.full_name ?? "Cashier"}
          </h1>
          <p className="text-muted-foreground mt-1">
            Head to the POS terminal to start a sale, or open a shift to begin.
          </p>
        </motion.div>
        <div className="grid sm:grid-cols-2 gap-4">
          <a href="/pos" className="neu p-6 hover:shadow-lg transition">
            <div className="neu-primary w-12 h-12 rounded-xl flex items-center justify-center mb-3">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div className="font-semibold">POS Terminal</div>
            <div className="text-xs text-muted-foreground mt-1">Ring up a sale</div>
          </a>
          <a href="/shifts" className="neu p-6 hover:shadow-lg transition">
            <div className="neu-inset-sm w-12 h-12 rounded-xl flex items-center justify-center mb-3 text-primary">
              <Receipt className="h-5 w-5" />
            </div>
            <div className="font-semibold">My Shifts</div>
            <div className="text-xs text-muted-foreground mt-1">Open, close and reconcile</div>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <p className="text-sm text-muted-foreground">{greeting},</p>
        <h1 className="text-3xl font-bold tracking-tight">
          {profile?.full_name ?? "Administrator"}
        </h1>
        <p className="text-muted-foreground mt-1">
          Here's what's happening at Sapien Farmcare today.
        </p>
      </motion.div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {cards.map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            className="neu p-5"
          >
            <div className="flex items-start justify-between mb-4">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  s.tone === "primary"
                    ? "neu-primary"
                    : s.tone === "success"
                    ? "bg-[color-mix(in_oklab,var(--success)_20%,transparent)] text-[color:var(--success)]"
                    : s.tone === "warning"
                    ? "bg-[color-mix(in_oklab,var(--warning)_25%,transparent)] text-[color:var(--warning)]"
                    : "neu-inset-sm text-primary"
                }`}
              >
                <s.icon className="h-5 w-5" />
              </div>
            </div>
            <div className="text-2xl font-bold tracking-tight">{s.value}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </motion.div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="neu p-6 lg:col-span-2 min-h-[320px]"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold">Sales trend</h3>
              <p className="text-xs text-muted-foreground">Last 7 days</p>
            </div>
          </div>
          <div className="h-64">
            {trend.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground neu-inset-sm rounded-xl">
                Loading…
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: -10, right: 10, top: 10 }}>
                  <defs>
                    <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="day" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                    }}
                    formatter={(v: any) => money(Number(v))}
                  />
                  <Area type="monotone" dataKey="total" stroke="var(--primary)" strokeWidth={2} fill="url(#salesFill)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="neu p-6 min-h-[320px]"
        >
          <h3 className="font-semibold mb-1">Top selling products</h3>
          <p className="text-xs text-muted-foreground mb-4">This week</p>
          <div className="h-64">
            {top.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground neu-inset-sm rounded-xl">
                No sales yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={top} layout="vertical" margin={{ left: 10, right: 10 }}>
                  <XAxis type="number" hide />
                  <YAxis dataKey="name" type="category" width={110} stroke="var(--muted-foreground)" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                    }}
                  />
                  <Bar dataKey="qty" fill="var(--primary)" radius={[0, 8, 8, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
