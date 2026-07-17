import { Wifi, WifiOff, RefreshCw } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export function OnlineStatusPill() {
  const { online, pending } = useOnlineStatus();

  if (!online) {
    return (
      <div className="neu-inset-sm flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[color:var(--warning)]">
        <WifiOff className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Offline</span>
        {pending > 0 && <span className="ml-0.5">· {pending}</span>}
      </div>
    );
  }
  if (pending > 0) {
    return (
      <div className="neu-inset-sm flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-primary">
        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        <span className="hidden sm:inline">Syncing</span>
        <span>· {pending}</span>
      </div>
    );
  }
  return (
    <div className="neu-inset-sm flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[color:var(--success)]">
      <Wifi className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">Online</span>
    </div>
  );
}
