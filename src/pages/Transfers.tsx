import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/PageHeader';
import erp from '@/lib/erp';
import { useAuth } from '@/lib/auth';

type Transfer = any;

export default function Transfers() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin','super_admin','manager']);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [fromStore, setFromStore] = useState('');
  const [toStore, setToStore] = useState('');
  const [items, setItems] = useState<{product_id:string,quantity:string}[]>([]);

  const { data: transfers = [] } = useQuery({ queryKey: ['transfers'], queryFn: async () => { const { data, error } = await supabase.from('transfers').select('*').order('created_at',{ascending:false}); if (error) throw error; return data ?? []; } });
  const { data: stores = [] } = useQuery({ queryKey: ['stores_min'], queryFn: async () => { const { data, error } = await supabase.from('stores').select('id,name'); if (error) throw error; return data ?? []; } });
  const { data: products = [] } = useQuery({ queryKey: ['products_min'], queryFn: async () => { const { data, error } = await supabase.from('products').select('id,name'); if (error) throw error; return data ?? []; } });

  const create = useMutation({
    mutationFn: async () => {
      if (!fromStore || !toStore) throw new Error('Select stores');
      const transfer_no = `T-${Date.now().toString().slice(-8)}`;
      const { data: t, error: e1 } = await supabase.from('transfers').insert({ transfer_no, from_store_id: fromStore, to_store_id: toStore }).select('id').single();
      if (e1) throw e1;
      const rows = items.filter(i=>i.product_id && Number(i.quantity)>0).map(i=>({ transfer_id: t.id, product_id: i.product_id, quantity: Number(i.quantity) }));
      if (rows.length) {
        const { error: e2 } = await supabase.from('transfer_items').insert(rows);
        if (e2) throw e2;
      }
    },
    onSuccess: () => { toast.success('Transfer created'); qc.invalidateQueries({ queryKey: ['transfers'] }); setOpen(false); setItems([]); },
    onError: (e: Error) => toast.error(e.message),
  });

  const approve = useMutation({ mutationFn: async (id:string) => { const { data, error } = await erp.approveTransfer(id); if (error) throw error; return data; }, onSuccess:()=>{ toast.success('Transfer approved'); qc.invalidateQueries({ queryKey: ['transfers'] }); }, onError:(e:Error)=>toast.error(e.message) });
  const dispatch = useMutation({ mutationFn: async (id:string) => { const { data, error } = await erp.dispatchTransfer(id); if (error) throw error; return data; }, onSuccess:()=>{ toast.success('Transfer dispatched'); qc.invalidateQueries({ queryKey: ['transfers'] }); }, onError:(e:Error)=>toast.error(e.message) });
  const receive = useMutation({ mutationFn: async (id:string) => { const { data, error } = await erp.receiveTransfer(id); if (error) throw error; return data; }, onSuccess:()=>{ toast.success('Transfer received'); qc.invalidateQueries({ queryKey: ['transfers'] }); qc.invalidateQueries({ queryKey: ['product_stock_full'] }); }, onError:(e:Error)=>toast.error(e.message) });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Transfers" subtitle="Inter-store stock transfers" actions={canManage && <button className="neu-success px-4 py-2" onClick={()=>setOpen(true)}><Plus className="h-4 w-4"/>New</button>} />

      <div className="neu p-4">
        {transfers.length === 0 ? <div className="text-muted-foreground">No transfers.</div> : (
          <div className="grid gap-3">
            {transfers.map((t:Transfer)=> (
              <div key={t.id} className="neu p-3 flex items-center justify-between">
                <div>
                  <div className="font-semibold">{t.transfer_no} <span className="text-sm text-muted-foreground">{t.status}</span></div>
                  <div className="text-sm text-muted-foreground">From {t.from_store_id} → To {t.to_store_id}</div>
                </div>
                <div className="flex gap-2">
                  {t.status === 'draft' && <button className="neu-pressable px-3" onClick={()=>approve.mutate(t.id)}>Approve</button>}
                  {t.status === 'approved' && <button className="neu-pressable px-3" onClick={()=>dispatch.mutate(t.id)}>Dispatch</button>}
                  {(t.status === 'dispatched' || t.status === 'in_transit') && <button className="neu-pressable px-3" onClick={()=>receive.mutate(t.id)}>Receive</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="neu bg-background p-6 w-full max-w-2xl">
            <div className="flex items-center justify-between mb-4"><h3 className="text-lg font-semibold">New Transfer</h3><button onClick={()=>setOpen(false)} className="neu-pressable p-2"><X className="h-4 w-4"/></button></div>
            <div className="grid gap-3">
              <label className="text-xs">From store</label>
              <select className="neu-input" value={fromStore} onChange={(e)=>setFromStore(e.target.value)}>
                <option value="">Select</option>
                {stores.map((s:any)=>(<option key={s.id} value={s.id}>{s.name}</option>))}
              </select>
              <label className="text-xs">To store</label>
              <select className="neu-input" value={toStore} onChange={(e)=>setToStore(e.target.value)}>
                <option value="">Select</option>
                {stores.map((s:any)=>(<option key={s.id} value={s.id}>{s.name}</option>))}
              </select>
              <label className="text-xs">Items</label>
              <div className="grid gap-2">
                {items.map((it,idx)=> (
                  <div key={idx} className="grid grid-cols-3 gap-2">
                    <select className="neu-input" value={it.product_id} onChange={(e)=>{ const copy=[...items]; copy[idx].product_id=e.target.value; setItems(copy); }}>
                      <option value="">Product</option>
                      {products.map((p:any)=>(<option key={p.id} value={p.id}>{p.name}</option>))}
                    </select>
                    <input className="neu-input" type="number" step="0.001" value={it.quantity} onChange={(e)=>{ const copy=[...items]; copy[idx].quantity=e.target.value; setItems(copy); }} />
                    <button type="button" className="neu-pressable" onClick={()=>setItems(items.filter((_,i)=>i!==idx))}>Remove</button>
                  </div>
                ))}
                <div>
                  <button className="neu-pressable px-3" onClick={()=>setItems([...items,{product_id:'',quantity:'0'}])}>Add item</button>
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-3">
                <button className="neu-pressable px-3" onClick={()=>setOpen(false)}>Cancel</button>
                <button className="neu-success px-4" onClick={()=>create.mutate()}>Create</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
