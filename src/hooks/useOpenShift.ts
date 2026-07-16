import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export interface OpenShift {
  id: string;
  cashier_id: string;
  branch_id: string;
  opened_at: string;
  opening_cash: number;
  status: "open" | "closed";
  total_sales: number;
}

export function useOpenShift() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["open_shift", user?.id],
    enabled: !!user?.id,
    queryFn: async (): Promise<OpenShift | null> => {
      const { data, error } = await supabase
        .from("shifts")
        .select("*")
        .eq("cashier_id", user!.id)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as OpenShift | null) ?? null;
    },
  });
}
