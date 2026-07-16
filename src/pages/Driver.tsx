import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Car, Play, Square, Truck, X, CheckCircle2, MapPin, Package as PackageIcon } from "lucide-react";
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
  amount_due: number;
  amount_collected: number;
  sale_id: string | null;
  customer_id: string | null;
  customers: { name: string; phone: string | null } | null;
  vehicles: { plate_no: string } | null;
  sales: { receipt_no: string } | null;
}

interface Trip {
  id: string;
  started_at: string;
  ended_at: string | null;
  notes: string | null;
  start_odometer: number | null;
  end_odometer: number | null;
  vehicle_id: string | null;
  vehicles: { plate_no: string } | null;
}

export default function Driver() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [openPOD, setOpenPOD] = useState<Delivery | null>(null);
  const [openTrip, setOpenTrip] = useState<"start" | "end" | null>(null);
  const [odometer, setOdometer] = useState("");
  const [tripVehicle, setTripVehicle] = useState("");
  const [tripNotes, setTripNotes] = useState("");

  const { data: myDeliveries = [] } = useQuery<Delivery[]>({
    queryKey: ["my_deliveries", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("deliveries")
        .select("*, customers(name,phone), vehicles(plate_no), sales(receipt_no)")
        .eq("driver_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: openTripRow } = useQuery<Trip | null>({
    queryKey: ["open_trip", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("trips")
        .select("*, vehicles(plate_no)")
        .eq("driver_id", user!.id)
        .is("ended_at", null)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data ?? null;
    },
  });

  const { data: recentTrips = [] } = useQuery<Trip[]>({
    queryKey: ["my_trips", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("trips")
        .select("*, vehicles(plate_no)")
        .eq("driver_id", user!.id)
        .order("started_at", { ascending: false })
        .limit(10);
      return data ?? [];
    },
  });

  const { data: vehicles = [] } = useQuery({
    queryKey: ["vehicles_active"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("vehicles").select("id,plate_no,model").eq("is_active", true).order("plate_no");
      return data ?? [];
    },
  });

  const active = useMemo(() => myDeliveries.filter((d) => d.status === "assigned" || d.status === "in_transit"), [myDeliveries]);
  const done = useMemo(() => myDeliveries.filter((d) => d.status === "delivered"), [myDeliveries]);

  const dispatch = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any)
        .from("deliveries")
        .update({ status: "in_transit", dispatched_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Marked in transit");
      qc.invalidateQueries({ queryKey: ["my_deliveries"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const completeDelivery = useMutation({
    mutationFn: async (p: { id: string; signer: string; notes: string; collected: number; method: string }) => {
      const { error } = await (supabase as any).rpc("complete_delivery", {
        _delivery_id: p.id,
        _pod_signer: p.signer,
        _pod_notes: p.notes,
        _amount_collected: p.collected,
        _payment_method: p.method,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Delivery completed");
      qc.invalidateQueries({ queryKey: ["my_deliveries"] });
      setOpenPOD(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const startTrip = useMutation({
    mutationFn: async () => {
      const { error } = await (supabase as any).from("trips").insert({
        driver_id: user!.id,
        vehicle_id: tripVehicle || null,
        start_odometer: odometer ? Number(odometer) : null,
        notes: tripNotes || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Trip started");
      qc.invalidateQueries({ queryKey: ["open_trip"] });
      qc.invalidateQueries({ queryKey: ["my_trips"] });
      setOpenTrip(null);
      setOdometer(""); setTripNotes(""); setTripVehicle("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const endTrip = useMutation({
    mutationFn: async () => {
      if (!openTripRow) return;
      const { error } = await (supabase as any)
        .from("trips")
        .update({
          ended_at: new Date().toISOString(),
          end_odometer: odometer ? Number(odometer) : null,
          notes: tripNotes || openTripRow.notes,
        })
        .eq("id", openTripRow.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Trip closed");
      qc.invalidateQueries({ queryKey: ["open_trip"] });
      qc.invalidateQueries({ queryKey: ["my_trips"] });
      setOpenTrip(null);
      setOdometer(""); setTripNotes("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Driver Console"
        subtitle="Trips, deliveries and proof of delivery"
        icon={Car}
        actions={
          openTripRow ? (
            <button onClick={() => setOpenTrip("end")} className="neu-pressable px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold text-destructive">
              <Square className="h-4 w-4" /> End Trip
            </button>
          ) : (
            <button onClick={() => setOpenTrip("start")} className="neu-primary px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold">
              <Play className="h-4 w-4" /> Start Trip
            </button>
          )
        }
      />

      {openTripRow && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="neu p-5 flex items-center gap-4">
          <div className="neu-primary w-12 h-12 rounded-xl flex items-center justify-center">
            <Truck className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <div className="font-semibold">Trip in progress</div>
            <div className="text-xs text-muted-foreground">
              Started {dateTime(openTripRow.started_at)}
              {openTripRow.vehicles?.plate_no && ` · ${openTripRow.vehicles.plate_no}`}
              {openTripRow.start_odometer != null && ` · Start ${openTripRow.start_odometer} km`}
            </div>
          </div>
        </motion.div>
      )}

      <section>
        <h2 className="font-semibold mb-3">Active deliveries ({active.length})</h2>
        <div className="grid md:grid-cols-2 gap-3">
          {active.length === 0 ? (
            <div className="neu p-8 text-center text-sm text-muted-foreground md:col-span-2">No active deliveries.</div>
          ) : active.map((d) => (
            <div key={d.id} className="neu p-4">
              <div className="flex justify-between items-start mb-2">
                <div>
                  <div className="font-semibold">{d.customers?.name ?? "Walk-in"}</div>
                  {d.sales?.receipt_no && <div className="text-xs text-muted-foreground">{d.sales.receipt_no}</div>}
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-semibold ${d.status === "in_transit" ? "bg-[color-mix(in_oklab,var(--warning)_25%,transparent)] text-[color:var(--warning)]" : "bg-[color-mix(in_oklab,var(--primary)_20%,transparent)] text-primary"}`}>
                  {d.status.replace("_", " ")}
                </span>
              </div>
              {d.delivery_address && (
                <div className="text-xs text-muted-foreground flex items-center gap-1 mb-1">
                  <MapPin className="h-3 w-3 shrink-0" />{d.delivery_address}
                </div>
              )}
              {d.contact_phone && <div className="text-xs text-muted-foreground mb-2">☎ {d.contact_phone}</div>}
              <div className="flex items-center justify-between mt-3">
                <div className="text-sm font-semibold">{money(d.amount_due)}</div>
                <div className="flex gap-2">
                  {d.status === "assigned" && (
                    <button onClick={() => dispatch.mutate(d.id)} className="neu-pressable px-3 py-1.5 rounded-lg text-xs font-medium">
                      Dispatch
                    </button>
                  )}
                  <button onClick={() => setOpenPOD(d)} className="neu-primary px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Complete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="font-semibold mb-3">Recent completed</h2>
        <div className="neu p-4 space-y-2">
          {done.length === 0 ? (
            <div className="text-center text-sm text-muted-foreground py-6">Nothing yet.</div>
          ) : done.slice(0, 8).map((d) => (
            <div key={d.id} className="neu-inset-sm p-3 flex justify-between items-center">
              <div>
                <div className="text-sm font-medium">{d.customers?.name ?? "Walk-in"}</div>
                <div className="text-xs text-muted-foreground">{d.delivery_address}</div>
              </div>
              <div className="text-right text-xs">
                <div className="font-semibold">{money(d.amount_due)}</div>
                {d.amount_collected > 0 && <div className="text-[color:var(--success)]">+{money(d.amount_collected)}</div>}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="font-semibold mb-3">Recent trips</h2>
        <div className="neu p-4 space-y-2">
          {recentTrips.length === 0 ? (
            <div className="text-center text-sm text-muted-foreground py-6">No trips yet.</div>
          ) : recentTrips.map((t) => (
            <div key={t.id} className="neu-inset-sm p-3 flex justify-between items-center text-sm">
              <div>
                <div>{dateTime(t.started_at)} {t.ended_at ? `→ ${dateTime(t.ended_at)}` : "· ongoing"}</div>
                <div className="text-xs text-muted-foreground">
                  {t.vehicles?.plate_no ?? "No vehicle"}
                  {t.start_odometer != null && ` · ${t.start_odometer}${t.end_odometer != null ? ` → ${t.end_odometer} km (${Number(t.end_odometer) - Number(t.start_odometer)} km)` : ""}`}
                </div>
              </div>
              {!t.ended_at && <span className="text-[10px] uppercase font-semibold text-[color:var(--warning)]">Open</span>}
            </div>
          ))}
        </div>
      </section>

      {openPOD && (
        <PODModal
          delivery={openPOD}
          onClose={() => setOpenPOD(null)}
          onSubmit={(signer: string, notes: string, collected: number, method: string) =>
            completeDelivery.mutate({ id: openPOD.id, signer, notes, collected, method })
          }
        />
      )}

      {openTrip && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="neu bg-card w-full max-w-md p-6">
            <div className="flex justify-between mb-4">
              <h3 className="font-semibold text-lg">{openTrip === "start" ? "Start Trip" : "End Trip"}</h3>
              <button onClick={() => setOpenTrip(null)} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3">
              {openTrip === "start" && (
                <div>
                  <label className="text-xs text-muted-foreground">Vehicle</label>
                  <select value={tripVehicle} onChange={(e) => setTripVehicle(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
                    <option value="">— None —</option>
                    {vehicles.map((v: any) => <option key={v.id} value={v.id}>{v.plate_no}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-muted-foreground">{openTrip === "start" ? "Start" : "End"} odometer (km)</label>
                <input type="number" value={odometer} onChange={(e) => setOdometer(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Notes</label>
                <textarea value={tripNotes} onChange={(e) => setTripNotes(e.target.value)} rows={2} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
              </div>
              <button
                onClick={() => (openTrip === "start" ? startTrip.mutate() : endTrip.mutate())}
                className="neu-primary w-full py-3 rounded-xl font-semibold"
              >
                {openTrip === "start" ? "Start Trip" : "End Trip"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PODModal({ delivery, onClose, onSubmit }: any) {
  const [signer, setSigner] = useState("");
  const [notes, setNotes] = useState("");
  const [collected, setCollected] = useState(String(delivery.amount_due ?? 0));
  const [method, setMethod] = useState("cash");

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="neu bg-card w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between mb-4">
          <h3 className="font-semibold text-lg">Proof of Delivery</h3>
          <button onClick={onClose} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
        </div>
        <div className="neu-inset-sm p-3 mb-3 text-sm">
          <div className="font-medium">{delivery.customers?.name ?? "Walk-in"}</div>
          {delivery.delivery_address && <div className="text-xs text-muted-foreground">{delivery.delivery_address}</div>}
          <div className="text-xs mt-1">Amount due: <span className="font-semibold">{money(delivery.amount_due)}</span></div>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted-foreground">Received by (signer name)</label>
            <input value={signer} onChange={(e) => setSigner(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Amount collected</label>
              <input type="number" value={collected} onChange={(e) => setCollected(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Method</label>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent">
                <option value="cash">Cash</option>
                <option value="mpesa">M-Pesa</option>
                <option value="card">Card</option>
                <option value="bank">Bank</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="neu-inset-sm w-full px-3 py-2 rounded-xl bg-transparent" />
          </div>
          <button
            disabled={!signer.trim()}
            onClick={() => onSubmit(signer, notes, Number(collected) || 0, method)}
            className="neu-primary w-full py-3 rounded-xl font-semibold disabled:opacity-50"
          >
            Confirm Delivery
          </button>
        </div>
      </div>
    </div>
  );
}
