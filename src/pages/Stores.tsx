import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/lib/auth';

interface Store { id: string; name: string; code: string | null; type: string; address: string | null; }

export default function Stores() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin','super_admin','manager']);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', type: 'Main Warehouse', address: '' });

  const { data: stores = [], isLoading } = useQuery<Store[]>({
    queryKey: ['stores'],
    queryFn: async () => {
      const { data, error } = await supabase.from('stores').select('*').order('name');
      if (error) throw error; return data ?? [];
    }
  });

  const save = useMutation({
    mutationFn: async (payload: any) => {
      const { error } = await supabase.from('stores').insert(payload);
      if (error) throw error;
    },
    onSuccess: () => { toast.success('Store created'); qc.invalidateQueries({ queryKey: ['stores'] }); setOpen(false); setForm({ name:'',code:'',type:'Main Warehouse',address:'' }); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Stores" subtitle="Manage warehouses and shop stores"
        actions={canManage && <button className="neu-success px-4 py-2 flex items-center gap-2" onClick={() => setOpen(true)}><Plus className="h-4 w-4"/> New Store</button>} />

      {isLoading ? <div className="neu p-6 text-center">Loading…</div> : (
        <div className="grid md:grid-cols-2 gap-4">
          {stores.map(s => (
            <div key={s.id} className="neu p-4">
              <div className="font-semibold">{s.name} {s.code && <span className="text-xs text-muted-foreground">({s.code})</span>}</div>
              <div className="text-sm text-muted-foreground">{s.type}</div>
              {s.address && <div className="mt-2 text-sm">{s.address}</div>}
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="neu bg-background p-6 w-full max-w-lg">
            <div className="flex items-center justify-between mb-4"><h3 className="text-lg font-semibold">New Store</h3><button onClick={() => setOpen(false)} className="neu-pressable p-2"><X className="h-4 w-4"/></button></div>
            <form onSubmit={(e) => { e.preventDefault(); save.mutate(form); }} className="grid gap-3">
              <label className="text-xs">Name</label>
              <input className="neu-input" value={form.name} onChange={(e)=>setForm({...form,name:e.target.value})} required />
              <label className="text-xs">Code</label>
              <input className="neu-input" value={form.code} onChange={(e)=>setForm({...form,code:e.target.value})} />
              <label className="text-xs">Type</label>
              <input className="neu-input" value={form.type} onChange={(e)=>setForm({...form,type:e.target.value})} />
              <label className="text-xs">Address</label>
              <input className="neu-input" value={form.address} onChange={(e)=>setForm({...form,address:e.target.value})} />
              <div className="flex justify-end gap-2 mt-3">
                <button type="button" onClick={() => setOpen(false)} className="neu-pressable px-3 py-2">Cancel</button>
                <button type="submit" className="neu-success px-4 py-2">Create</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
