import { motion } from "framer-motion";
import {
  DollarSign, TrendingUp, ShoppingBag, Package, AlertTriangle,
  CreditCard, Users, Receipt,
} from "lucide-react";
import { useAuth } from "@/lib/auth";

const STATS = [
  { label: "Today's Sales", value: "KSh 0", icon: DollarSign, tone: "primary" },
  { label: "Gross Profit", value: "KSh 0", icon: TrendingUp, tone: "success" },
  { label: "Transactions", value: "0", icon: Receipt, tone: "default" },
  { label: "Average Basket", value: "KSh 0", icon: ShoppingBag, tone: "default" },
  { label: "Stock Value", value: "KSh 0", icon: Package, tone: "default" },
  { label: "Low Stock", value: "0", icon: AlertTriangle, tone: "warning" },
  { label: "Pending Credits", value: "KSh 0", icon: CreditCard, tone: "default" },
  { label: "Active Customers", value: "0", icon: Users, tone: "default" },
];

export default function Dashboard() {
  const { profile } = useAuth();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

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
        {STATS.map((s, i) => (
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
          <div className="h-56 flex items-center justify-center text-sm text-muted-foreground neu-inset-sm">
            Charts populate once you record your first sale.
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
          <div className="h-56 flex items-center justify-center text-sm text-muted-foreground neu-inset-sm">
            No sales yet.
          </div>
        </motion.div>
      </div>
    </div>
  );
}
