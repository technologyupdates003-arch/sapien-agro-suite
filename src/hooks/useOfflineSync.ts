import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  listPendingSales,
  removePendingSale,
  markPendingSaleError,
} from "@/lib/offline-db";

/**
 * Background drain of the pending offline-sales queue.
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
        const pending = await listPendingSales();
        if (!pending.length) return;
        let ok = 0;
        for (const row of pending) {
          if (cancelled) break;
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { data, error } = await supabase.rpc("process_sale", row.payload as any);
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
        if (ok > 0) {
          qc.invalidateQueries({ queryKey: ["pos_products"] });
          qc.invalidateQueries({ queryKey: ["sales"] });
          qc.invalidateQueries({ queryKey: ["customers"] });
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
