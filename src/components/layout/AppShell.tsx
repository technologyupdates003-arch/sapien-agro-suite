import { Outlet, useLocation, Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard, ShoppingCart, Package, Boxes, Receipt, CreditCard,
  Users, Truck, ClipboardList, UserCog, BarChart3, Settings as SettingsIcon,
  Route as RouteIcon, Car, Clock, LogOut, Search, Bell, Leaf, Menu, X,
} from "lucide-react";
import { useState, useMemo } from "react";
import { useAuth, AppRole } from "@/lib/auth";
import { toast } from "sonner";
import { NotificationBell } from "@/components/NotificationBell";
import { DigitalClock } from "@/components/DigitalClock";
import { OnlineStatusPill } from "@/components/OnlineStatusPill";
import { useOfflineSync } from "@/hooks/useOfflineSync";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: AppRole[];
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Overview",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["admin", "super_admin", "manager"] },
    ],
  },
  {
    section: "Sales",
    items: [
      { to: "/pos", label: "POS Terminal", icon: ShoppingCart, roles: ["admin", "super_admin", "manager", "cashier"] },
      { to: "/shifts", label: "Shifts", icon: Clock, roles: ["admin", "super_admin", "manager", "cashier"] },
      { to: "/sales", label: "Sales", icon: Receipt, roles: ["admin", "super_admin", "manager"] },
      { to: "/credits", label: "Credit Sales", icon: CreditCard },
      { to: "/customers", label: "Customers", icon: Users },
    ],
  },
  {
    section: "Inventory",
    items: [
      { to: "/products", label: "Products", icon: Package, roles: ["admin", "super_admin", "manager"] },
      { to: "/inventory", label: "Stock Movements", icon: Boxes, roles: ["admin", "super_admin", "manager"] },
      { to: "/stores", label: "Stores", icon: Boxes, roles: ["admin", "super_admin", "manager"] },
      { to: "/transfers", label: "Transfers", icon: RouteIcon, roles: ["admin", "super_admin", "manager"] },
      { to: "/suppliers", label: "Suppliers", icon: Truck, roles: ["admin", "super_admin", "manager"] },
      { to: "/supplier-dashboard", label: "Supplier Dashboard", icon: ClipboardList, roles: ["admin", "super_admin", "manager"] },
      { to: "/purchases", label: "Purchases", icon: ClipboardList, roles: ["admin", "super_admin", "manager"] },
      { to: "/audit-logs", label: "Audit Logs", icon: Clock, roles: ["admin", "super_admin", "manager"] },
      { to: "/offline-queue", label: "Offline Queue", icon: Bell, roles: ["admin", "super_admin", "manager"] },
    ],
  },
  {
    section: "Field Ops",
    items: [
      { to: "/distributor", label: "Distributor", icon: RouteIcon, roles: ["admin", "super_admin", "distributor"] },
      { to: "/driver", label: "Driver", icon: Car, roles: ["admin", "super_admin", "driver"] },
    ],
  },
  {
    section: "Administration",
    items: [
      { to: "/staff", label: "Staff", icon: UserCog, roles: ["admin", "super_admin"] },
      { to: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "super_admin", "manager"] },
      { to: "/settings", label: "Settings", icon: SettingsIcon, roles: ["admin", "super_admin"] },
    ],
  },
];

export function AppShell() {
  const { profile, roles, signOut, hasAnyRole } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  useOfflineSync();
  
  

  const visibleSections = useMemo(
    () =>
      NAV.map((s) => ({
        ...s,
        items: s.items.filter((i) => !i.roles || hasAnyRole(i.roles)),
      })).filter((s) => s.items.length > 0),
    [roles], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const handleSignOut = async () => {
    await signOut();
    toast.success("Signed out");
    navigate("/auth", { replace: true });
  };

  const primaryRole = roles[0] ?? "cashier";

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-72 p-4 transition-transform lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="neu h-full flex flex-col p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-6">
            <Link to="/dashboard" className="flex items-center gap-3">
              <div className="neu-primary w-11 h-11 flex items-center justify-center">
                <Leaf className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <div className="font-bold text-sm">Sapien</div>
                <div className="text-xs text-muted-foreground">Farmcare ERP</div>
              </div>
            </Link>
            <button
              onClick={() => setMobileOpen(false)}
              className="lg:hidden neu-pressable p-2"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto -mx-1 px-1 space-y-5">
            {visibleSections.map((section) => (
              <div key={section.section}>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-3 mb-2">
                  {section.section}
                </div>
                <div className="space-y-1">
                  {section.items.map((item) => {
                    const active = location.pathname === item.to;
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                          active
                            ? "neu-inset-sm text-primary"
                            : "text-foreground/70 hover:text-foreground hover:neu-sm"
                        }`}
                      >
                        <Icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="mt-4 neu-inset-sm p-3 flex items-center gap-3">
            <div className="neu-primary w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold">
              {(profile?.full_name ?? profile?.email ?? "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">
                {profile?.full_name ?? profile?.email}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-primary font-semibold">
                {primaryRole.replace("_", " ")}
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="neu-pressable p-2"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/20 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Main */}
      <main className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 px-4 lg:px-8 pt-4 pb-3">
          <div className="neu-sm flex items-center gap-3 px-4 py-2.5">
            <button
              className="lg:hidden neu-pressable p-2"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="neu-inset-sm flex-1 flex items-center gap-2 px-3 py-1.5">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                placeholder="Search products, customers, receipts…"
                className="flex-1 bg-transparent outline-none text-sm"
              />
            </div>
            <OnlineStatusPill />
            <DigitalClock />
            <NotificationBell />
          </div>
        </header>

        <div className="flex-1 px-4 lg:px-8 pb-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
