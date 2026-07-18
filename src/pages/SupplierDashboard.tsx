import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/PageHeader';
import { money, dateShort } from '@/lib/format';

export default function SupplierDashboard() {
  const [selected, setSelected] = useState<string | null>(null);
  const { data: suppliers = [] } = useQuery({ queryKey: ['suppliers_list'], queryFn: async () => { const { data, error } = await supabase.from('suppliers').select('*').order('name'); if (error) throw error; return data ?? []; } });
  const { data: purchases = [] } = useQuery({ enabled: !!selected, queryKey: ['supplier_purchases', selected], queryFn: async () => { const { data, error } = await supabase.from('purchases').select('*').eq('supplier_id', selected).order('created_at',{ascending:false}); if (error) throw error; return data ?? []; } });

  const totalOutstanding = purchases.reduce((s:any,p:any)=>s + Number(p.balance_due||0),0);

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Suppliers" subtitle="Supplier profile, ledger and purchases" />
      <div className="grid md:grid-cols-3 gap-4">
        <div className="neu p-3">
          <h4 className="font-semibold mb-3">Suppliers</h4>
          {suppliers.map((s:any)=>(
            <div key={s.id} className={`p-2 rounded cursor-pointer ${selected===s.id? 'bg-muted' : ''}`} onClick={()=>setSelected(s.id)}>
              <div className="font-medium">{s.name}</div>
              <div className="text-xs text-muted-foreground">{s.phone}</div>
            </div>
          ))}
        </div>
        <div className="md:col-span-2">
          {selected ? (
            <div>
              <div className="neu p-3 mb-3">
                <div className="text-sm">Outstanding balance</div>
                <div className="font-semibold text-lg">{money(totalOutstanding)}</div>
              </div>
              <div className="neu p-3">
                <h4 className="font-semibold mb-2">Purchases</h4>
                {purchases.length===0 ? <div className="text-muted-foreground">No purchases</div> : (
                  <div className="grid gap-2">
                    {purchases.map((p:any)=> (
                      <div key={p.id} className="p-2 border rounded">
                        <div className="font-medium">{p.purchase_no} <span className="text-xs text-muted-foreground">{dateShort(p.created_at)}</span></div>
                        <div className="text-sm">Total: {money(p.total)} Paid: {money(p.amount_paid)} Due: {money(p.balance_due)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="neu p-4">Select a supplier to view details</div>
          )}
        </div>
      </div>
    </div>
  );
}
