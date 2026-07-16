import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Route as RouteIcon, Plus, Truck, X, MapPin, User, Package as PackageIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money, dateTime } from "@/lib/format";
import { useAuth } from "@/lib/auth";

type Status = "pending" | "assigned" | "in_transit" | "delivered" | "failed" | "cancelled";

interface Delivery {
  id: string;
  status: Status;
  delivery_address: string | null;
  contact_phone: string | null;
  scheduled_for: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  amount_due: number;
  amount_collected: number;
  notes: string | null;
  sale_id: string | null;
  customer_id: string | null;
  driver_id: string | null;
  vehicle_id: string | null;
  branch_id: string | null;
  customers: { name: string } | null;
  vehicles: { plate_no: string } | null;
  sales: { receipt_no: string; total: number } | null;
}

const STATUS_TONE: Record<Status, string> = {
  pending: "bg-[color-mix(in_oklab,var(--muted-foreground)_20%,transparent)]",
  assigned: "bg-[color-mix(in_oklab,var(--primary)_20%,transparent)] text-primary",
  in_transit: "bg-[color-mix(in_oklab,var(--warning)_25%,transparent)] text-[color:var(--warning)]",
  delivered: "bg-[color-mix(in_oklab,var(--success)_20%,transparent)] text-[color:var(--success)]",
  failed: "bg-destructive/20 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

export default function Distributor() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(["admin", "super_admin", "manager", "distributor"]);
  const qc = useQueryClient();
  const [openNew, setOpenNew] = useState(false);
  const [openAssign, setOpenAssign] = useState<Delivery | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");

  const { data: deliveries = [] } = useQuery<Delivery[]>({
    queryKey: ["deliveries_all"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("deliveries")
        .select("*, customers(name), vehicles(plate_no), sales(receipt_no,total)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["cust_min"],
    queryFn: async () => {
      const { data } = await supabase.from("customers").select("id,name,phone,address").order("name");
      return data ?? [];
    },
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches_min"],
    queryFn: async () => {
      const { data } = await supabase.from("branches").select("id,name").order("name");
      return data ?? [];
    },
  });

  const { data: vehicles = [] } = useQuery({
    queryKey: ["vehicles_active"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("vehicles")
        .select("id,plate_no,model,assigned_driver")
        .eq("is_active", true)
        .order("plate_no");
      return data ?? [];
    },
  });

  const { data: drivers = [] } = useQuery({
    queryKey: ["drivers_list"],
    queryFn: async () => {
      const { data } = await supabase
        .from("user_roles")
        .select("user_id, profiles!user_roles_user_id_fkey(id,full_name,email)")
        .in("role", ["driver", "distributor"]);
      return (data ?? []).map((r: any) => r.profiles).filter(Boolean);
    },
  });

  const filtered = useMemo(
    () => (filter === "all" ? deliveries : deliveries.filter((d) => d.status === filter)),
    [deliveries, filter],
  );

  const stats = useMemo(() => {
    const s = { pending: 0, in_transit: 0, delivered: 0, collected: 0 };
    deliveries.forEach((d) => {
      if (d.status === "pending" || d.status === "assigned") s.pending++;
      if (d.status === "in_transit") s.in_transit++;
      if (d.status === "delivered") s.delivered++;
      s.collected += Number(d.amount_collected ?? 0);
    });
    return s;
  }, [deliveries]);

  const createDelivery = useMutation({
    mutationFn: async (payload: any) => {
      const { error } = await (supabase as any).from("deliveries").insert(payload);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Delivery created");
      qc.invalidateQueries({ queryKey: ["deliveries_all"] });
      setOpenNew(false);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const assignDelivery = useMutation({
    mutationFn: async ({ id, driver_id, vehicle_id }: any) => {
      const { error } = await (supabase as any)
        .from("deliveries")
        .update({ driver_id, vehicle_id, status: "assigned" })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Assigned");
      qc.invalidateQueries({ queryKey: ["deliveries_all"] });
      setOpenAssign(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Status }) => {
      const patch: any = { status };
      if (status === "in_transit") patch.dispatched_at = new Date().toISOString();
      const { error } = await (supabase as any).from("deliveries").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Updated");
      qc.invalidateQueries({ queryKey: ["deliveries_all"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const cards = [
    { label: "Pending / Assigned", value: String(stats.pending), tone: "default" },
    { label: "In Transit", value: String(stats.in_transit), tone: "warning" },
    { label: "Delivered", value: String(stats.delivered), tone: "success" },
    { label: "Collected", value: money(stats.collected), tone: "primary" },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Distribution Hub"
        subtitle="Plan, assign and track deliveries"
        icon={RouteIcon}
        actions={
          canManage && (
            <button onClick={() => setOpenNew(true)} className="neu-primary px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold">
              <Plus className="h-4 w-4" /> New Delivery
            </button>
          )
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {cards.map((c, i) => (
          <motion.div key={c.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="neu p-5">
            <div className="text-2xl font-bold">{c.value}</div>
            <div className="text-xs text-muted-foreground mt-1">{c.label}</div>
          </motion.div>
        ))}
      </div>

      <div className="neu p-2 flex gap-1 overflow-x-auto">
        {(["all", "pending", "assigned", "in_transit", "delivered", "failed", "cancelled"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap ${filter === s ? "neu-inset-sm text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            {s.replace("_", " ")}
          </button>
        ))}
      </div>

      <div className="neu p-4 space-y-2">
        {filtered.length === 0 ? (
          <div className="text-center text-sm text-muted-foreground py-10">No deliveries.</div>
        ) : (
          filtered.map((d) => (
            <div key={d.id} className="neu-inset-sm p-4 flex flex-col md:flex-row md:items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-semibold ${STATUS_TONE[d.status]}`}>
                    {d.status.replace("_", " ")}
                  </span>
                  <span className="text-sm font-semibold">{d.customers?.name ?? "Walk-in"}</span>
                  {d.sales?.receipt_no && <span className="text-xs text-muted-foreground">· {d.sales.receipt_no}</span>}
                </div>
                <div className="text-xs text-muted-foreground mt-1 flex items-center gap-3 flex-wrap">
                  {d.delivery_address && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{d.delivery_address}</span>}
                  {d.vehicles?.plate_no && <span className="flex items-center gap-1"><Truck className="h-3 w-3" />{d.vehicles.plate_no}</span>}
                  {d.scheduled_for && <span>Scheduled {dateTime(d.scheduled_for)}</span>}
                </div>
              </div>
              <div className="text-right text-sm shrink-0">
                <div className="font-semibold">{money(d.amount_due)}</div>
                {d.amount_collected > 0 && <div className="text-xs text-[color:var(--success)]">Collected {money(d.amount_collected)}</div>}
              </div>
              {canManage && (
                <div className="flex gap-1 shrink-0">
                  {(d.status === "pending" || d.status === "assigned") && (
                    <button onClick={() => setOpenAssign(d)} className="neu-pressable px-3 py-1.5 rounded-lg text-xs font-medium">
                      {d.driver_id ? "Reassign" : "Assign"}
                    </button>
                  )}
                  {d.status === "assigned" && (
                    <button onClick={() => setStatus.mutate({ id: d.id, status: "in_transit" })} className="neu-pressable px-3 py-1.5 rounded-lg text-xs font-medium">
                      Dispatch
                    </button>
                  )}
                  {d.status !== "delivered" && d.status !== "cancelled" && (
                    <button onClick={() => setStatus.mutate({ id: d.id, status: "cancelled" })} className="neu-pressable px-3 py-1.5 rounded-lg text-xs text-destructive">
                      Cancel
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {openNew && (
        <NewDeliveryModal
          onClose={() => setOpenNew(false)}
          onSubmit={(p: any) => createDelivery.mutate(p)}
          customers={customers}
          branches={branches}
        />
      )}

      {openAssign && (
        <AssignModal
          delivery={openAssign}
          drivers={drivers}
          vehicles={vehicles}
          onClose={() => setOpenAssign(null)}
          onSubmit={(driver_id: string, vehicle_id: string | null) => assignDelivery.mutate({ id: openAssign.id, driver_id, vehicle_id })}
        />
      )}
    </div>
  );
}

function NewDeliveryModal({ onClose, onSubmit, customers, branches }: any) {
  const [customerId, setCustomerId] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("0");
  const [scheduled, setScheduled] = useState("");
  const [notes, setNotes] = useState("");

  const cust = customers.find((c: any) => c.id === customerId);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="neu bg-card w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between mb-4">
          <h3 className="font-semibold text-lg">New Delivery</h3>
          <button onClick={onClose} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted-foreground">Customer</label>
            <select value={customerId} onChange={(e) => {
              setCustomerId(e.target.value);
              const c = customers.find((x: any) => x.id === e.target.value);
              if (c) { setAddress(c.address ?? ""); setPhone(c.phone ?? ""); }
            }} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
              <option value="">— Walk-in —</option>
              {customers.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Branch</label>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
              {branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Delivery Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Contact Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Amount Due</label>
              <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Scheduled for</label>
            <input type="datetime-local" value={scheduled} onChange={(e) => setScheduled(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
          </div>
          <button
            onClick={() => onSubmit({
              customer_id: customerId || null,
              branch_id: branchId || null,
              delivery_address: address || null,
              contact_phone: phone || null,
              amount_due: Number(amount) || 0,
              scheduled_for: scheduled ? new Date(scheduled).toISOString() : null,
              notes: notes || null,
              status: "pending",
            })}
            className="neu-primary w-full py-3 rounded-xl font-semibold"
          >
            Create Delivery
          </button>
        </div>
      </div>
    </div>
  );
}

function AssignModal({ delivery, drivers, vehicles, onClose, onSubmit }: any) {
  const [driverId, setDriverId] = useState(delivery.driver_id ?? "");
  const [vehicleId, setVehicleId] = useState(delivery.vehicle_id ?? "");

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="neu bg-card w-full max-w-md p-6">
        <div className="flex justify-between mb-4">
          <h3 className="font-semibold text-lg">Assign Delivery</h3>
          <button onClick={onClose} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted-foreground flex items-center gap-1"><User className="h-3 w-3" /> Driver</label>
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
              <option value="">— Select driver —</option>
              {drivers.map((d: any) => <option key={d.id} value={d.id}>{d.full_name ?? d.email}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground flex items-center gap-1"><Truck className="h-3 w-3" /> Vehicle</label>
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
              <option value="">— Select vehicle —</option>
              {vehicles.map((v: any) => <option key={v.id} value={v.id}>{v.plate_no} {v.model ? `· ${v.model}` : ""}</option>)}
            </select>
          </div>
          <button
            disabled={!driverId}
            onClick={() => onSubmit(driverId, vehicleId || null)}
            className="neu-primary w-full py-3 rounded-xl font-semibold disabled:opacity-50"
          >
            Assign
          </button>
        </div>
      </div>
    </div>
  );
}
