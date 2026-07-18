import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/PageHeader';
import { toast } from 'sonner';

export default function OfflineQueue() {
  const qc = useQueryClient();
  const { data: items = [], isLoading } = useQuery({ queryKey: ['offline_queue'], queryFn: async () => { const { data, error } = await supabase.from('offline_queue').select('*').order('created_at',{ascending:false}).limit(200); if (error) throw error; return data ?? []; } });

  const retry = useMutation({ mutationFn: async (id:string) => { const { error } = await supabase.from('offline_queue').update({ status: 'pending', attempts: 0, updated_at: new Date().toISOString() }).eq('id', id); if (error) throw error; }, onSuccess:()=>{ toast.success('Queued for retry'); qc.invalidateQueries({ queryKey: ['offline_queue'] }); }, onError:(e:Error)=>toast.error(e.message) });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Offline Queue" subtitle="Pending offline actions awaiting sync" />
      <div className="neu p-3">
        {isLoading ? <div>Loading…</div> : items.length===0 ? <div className="text-muted-foreground">No pending items</div> : (
          <div className="grid gap-2">
            {items.map((it:any)=> (
              <div key={it.id} className="neu p-3 flex items-start justify-between">
                <div>
                  <div className="font-medium">{it.action_type} • {it.status}</div>
                  <div className="text-xs text-muted-foreground">Device: {it.device_id} • Attempts: {it.attempts}</div>
                  <div className="text-sm mt-2">{JSON.stringify(it.payload)}</div>
                </div>
                <div className="flex flex-col gap-2">
                  <button className="neu-pressable px-3" onClick={()=>retry.mutate(it.id)}>Retry</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
