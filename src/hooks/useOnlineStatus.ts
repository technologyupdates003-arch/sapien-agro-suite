import { useEffect, useState } from "react";
import { pendingSalesCount } from "@/lib/offline-db";

export function useOnlineStatus() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);

    let cancelled = false;
    const refresh = async () => {
      const n = await pendingSalesCount();
      if (!cancelled) setPending(n);
    };
    refresh();
    const t = window.setInterval(refresh, 5000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.clearInterval(t);
    };
  }, []);

  return { online, pending };
}
