import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/PageHeader';
import { dateShort } from '@/lib/format';

export default function AuditLogs() {
  const [q, setQ] = useState('');
  const { data: logs = [], isLoading } = useQuery({ queryKey: ['audit_logs', q], queryFn: async () => {
    let builder = supabase.from('audit_logs').select('*').order('created_at',{ascending:false}).limit(200);
    if (q) builder = builder.ilike('source_table', `%${q}%`);
    const { data, error } = await builder;
    if (error) throw error; return data ?? [];
  }});

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Audit Logs" subtitle="Immutable audit trail for key events" />
      <div className="neu p-3 mb-3">
        <input className="neu-input" placeholder="Filter by table" value={q} onChange={(e)=>setQ(e.target.value)} />
      </div>
      {isLoading ? <div className="neu p-4 text-center">Loading…</div> : (
        <div className="grid gap-2">
          {logs.map((l:any)=> (
            <div key={l.id} className="neu p-3">
              <div className="text-sm text-muted-foreground">{l.source_table} • {l.action} • {dateShort(l.created_at)}</div>
              <div className="font-mono text-xs mt-2 overflow-x-auto">Old: {JSON.stringify(l.old_value)}
              <br/>New: {JSON.stringify(l.new_value)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
