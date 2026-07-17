import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  listPendingSales,
  removePendingSale,
  markPendingSaleError,
  listPendingCustomers,
  removePendingCustomer,
  markPendingCustomerError,
} from "@/lib/offline-db";

/**
 * Background drain of the pending offline queues (customers → sales).
 * Runs whenever the browser is online, on an interval and on `online` events.
 */
export function useOfflineSync() {
  const qc = useQueryClient();
  const running = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const drain = async () => {
      if (running.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      running.current = true;
      try {
        // 1. Drain pending customers first, keep a temp→real id map
        const pendingCustomers = await listPendingCustomers();
        const idMap: Record<string, string> = {};
        for (const row of pendingCustomers) {
          if (cancelled) break;
          try {
            const { data, error } = await supabase
              .from("customers")
              .insert({ ...row.data, is_active: true })
              .select("id")
              .single();
            if (error) throw error;
            const realId = (data as { id: string }).id;
            idMap[row.id] = realId;
            await removePendingCustomer(row.id);
          } catch (e) {
            await markPendingCustomerError(row.id, (e as Error).message);
            // Don't break — sales that don't reference this temp customer can still sync
          }
        }

        // 2. Drain pending sales, rewriting temp customer ids
        const pending = await listPendingSales();
        let ok = 0;
        for (const row of pending) {
          if (cancelled) break;
          const payload = { ...(row.payload as Record<string, unknown>) };
          const custId = payload._customer_id as string | null;
          if (custId && typeof custId === "string" && custId.startsWith("OFFLINE-CUST-")) {
            if (idMap[custId]) {
              payload._customer_id = idMap[custId];
            } else {
              // Customer sync still pending — skip this sale for now
              continue;
            }
          }
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { data, error } = await supabase.rpc("process_sale", payload as any);
            if (error) throw error;
            await removePendingSale(row.id);
            ok++;
            const info = data as { receipt_no?: string } | null;
            if (info?.receipt_no) {
              toast.success(`Offline sale synced → ${info.receipt_no}`);
            }
          } catch (e) {
            await markPendingSaleError(row.id, (e as Error).message);
            break; // stop on first failure to avoid hammering
          }
        }

        if (ok > 0 || Object.keys(idMap).length > 0) {
          qc.invalidateQueries({ queryKey: ["pos_products"] });
          qc.invalidateQueries({ queryKey: ["sales"] });
          qc.invalidateQueries({ queryKey: ["customers"] });
          qc.invalidateQueries({ queryKey: ["customers_min"] });
          qc.invalidateQueries({ queryKey: ["open_shift"] });
        }
      } finally {
        running.current = false;
      }
    };

    void drain();
    const onOnline = () => void drain();
    window.addEventListener("online", onOnline);
    const timer = window.setInterval(drain, 15000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.clearInterval(timer);
    };
  }, [qc]);
}
