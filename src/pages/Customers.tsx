import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Users, Plus, Search, Edit2, Trash2, X, Phone, Mail } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money } from "@/lib/format";
import { useAuth } from "@/lib/auth";

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  credit_limit: number;
  current_balance: number;
  notes: string | null;
  is_active: boolean;
}

interface FormState {
  id?: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  credit_limit: string;
  notes: string;
  is_active: boolean;
}

const empty: FormState = { name: "", phone: "", email: "", address: "", credit_limit: "0", notes: "", is_active: true };

export default function Customers() {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(["admin", "super_admin", "manager"]);
  const canCreate = hasAnyRole(["admin", "super_admin", "manager", "cashier"]);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [openForm, setOpenForm] = useState(false);
  const [form, setForm] = useState<FormState>(empty);

  const { data: customers = [], isLoading } = useQuery<Customer[]>({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(s) || (c.phone ?? "").includes(s),
    );
  }, [customers, search]);

  const save = useMutation({
    mutationFn: async (f: FormState) => {
      const payload = {
        name: f.name,
        phone: f.phone || null,
        email: f.email || null,
        address: f.address || null,
        credit_limit: Number(f.credit_limit) || 0,
        notes: f.notes || null,
        is_active: f.is_active,
      };
      if (f.id) {
        const { error } = await supabase.from("customers").update(payload).eq("id", f.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("customers").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(form.id ? "Customer updated" : "Customer created");
      qc.invalidateQueries({ queryKey: ["customers"] });
      setOpenForm(false); setForm(empty);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("customers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Customer deleted");
      qc.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openEdit = (c: Customer) => {
    setForm({
      id: c.id, name: c.name,
      phone: c.phone ?? "", email: c.email ?? "", address: c.address ?? "",
      credit_limit: String(c.credit_limit), notes: c.notes ?? "", is_active: c.is_active,
    });
    setOpenForm(true);
  };

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title="Customers"
        subtitle="Customer directory, credit terms and balances"
        actions={
          canCreate && (
            <button className="neu-success px-5 py-2.5 flex items-center gap-2 text-sm font-semibold text-white"
              onClick={() => { setForm(empty); setOpenForm(true); }}>
              <Plus className="h-4 w-4" /> Add Customer
            </button>
          )
        }
      />

      <div className="neu p-4 mb-4">
        <div className="neu-inset-sm flex items-center gap-2 px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone…"
            className="flex-1 bg-transparent outline-none text-sm" />
        </div>
      </div>

      {isLoading ? (
        <div className="neu p-8 text-center text-muted-foreground">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="neu p-8 text-center text-muted-foreground">No customers.</div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => {
            const overLimit = c.credit_limit > 0 && c.current_balance > c.credit_limit;
            return (
              <motion.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="neu p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="neu-primary w-10 h-10 rounded-xl flex items-center justify-center">
                      <Users className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="font-semibold">{c.name}</div>
                      {c.phone && <div className="text-xs text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone}</div>}
                      {c.email && <div className="text-xs text-muted-foreground flex items-center gap-1"><Mail className="h-3 w-3" />{c.email}</div>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {canManage && (
                      <>
                        <button className="neu-pressable p-1.5" onClick={() => openEdit(c)}><Edit2 className="h-3.5 w-3.5" /></button>
                        <button className="neu-pressable p-1.5 text-destructive"
                          onClick={() => confirm(`Delete ${c.name}?`) && remove.mutate(c.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <div className="neu-inset-sm p-3">
                    <div className="text-xs text-muted-foreground">Credit limit</div>
                    <div className="font-semibold">{money(c.credit_limit)}</div>
                  </div>
                  <div className="neu-inset-sm p-3">
                    <div className="text-xs text-muted-foreground">Owed</div>
                    <div className={`font-semibold ${overLimit ? "text-destructive" : c.current_balance > 0 ? "text-[color:var(--warning)]" : ""}`}>
                      {money(c.current_balance)}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {openForm && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold">{form.id ? "Edit customer" : "New customer"}</h2>
              <button onClick={() => setOpenForm(false)} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}
              className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Name *</label>
                <input required className="neu-input" value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Phone</label>
                <input className="neu-input" value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Email</label>
                <input type="email" className="neu-input" value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Address</label>
                <input className="neu-input" value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Credit limit (KSh)</label>
                <input type="number" step="0.01" className="neu-input" value={form.credit_limit}
                  onChange={(e) => setForm({ ...form, credit_limit: e.target.value })} />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notes</label>
                <textarea className="neu-input min-h-[70px]" value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              <div className="md:col-span-2 flex justify-end gap-2">
                <button type="button" onClick={() => setOpenForm(false)} className="neu-pressable px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={save.isPending}
                  className="neu-success px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {save.isPending ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}
