import { useMemo, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CreditCard, Search, User, Banknote, Smartphone, X, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { money, dateTime } from "@/lib/format";

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  credit_limit: number;
  current_balance: number;
}

interface CreditPayment {
  id: string;
  customer_id: string;
  amount: number;
  method: string;
  reference: string | null;
  created_at: string;
  customers: { name: string } | null;
}

type PayMethod = "cash" | "mpesa" | "card" | "bank_transfer";

export default function Credits() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [payFor, setPayFor] = useState<Customer | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PayMethod>("cash");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  const { data: customers = [], isLoading } = useQuery<Customer[]>({
    queryKey: ["credit_customers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("customers")
        .select("id,name,phone,credit_limit,current_balance")
        .gt("current_balance", 0)
        .order("current_balance", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: recent = [] } = useQuery<CreditPayment[]>({
    queryKey: ["credit_payments_recent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("credit_payments")
        .select("*, customers(name)")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data as unknown as CreditPayment[]) ?? [];
    },
  });

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(s) || (c.phone ?? "").includes(s));
  }, [customers, search]);

  const totals = useMemo(() => ({
    count: customers.length,
    outstanding: customers.reduce((s, c) => s + Number(c.current_balance), 0),
    overLimit: customers.filter((c) => c.credit_limit > 0 && c.current_balance > c.credit_limit).length,
  }), [customers]);

  const record = useMutation({
    mutationFn: async () => {
      if (!payFor) return;
      const amt = Number(amount);
      if (!amt || amt <= 0) throw new Error("Enter an amount");
      const { error } = await supabase.rpc("record_credit_payment", {
        _customer_id: payFor.id,
        _sale_id: undefined as unknown as string,
        _amount: amt,
        _method: method,
        _reference: reference,
        _notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Payment recorded");
      qc.invalidateQueries({ queryKey: ["credit_customers"] });
      qc.invalidateQueries({ queryKey: ["credit_payments_recent"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      setPayFor(null); setAmount(""); setReference(""); setNotes(""); setMethod("cash");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Credit Management" subtitle="Outstanding balances and customer repayments" />

      <div className="grid grid-cols-3 gap-4 mb-6">
        <Stat label="Customers with balance" value={String(totals.count)} />
        <Stat label="Total outstanding" value={money(totals.outstanding)} tone="warning" />
        <Stat label="Over credit limit" value={String(totals.overLimit)} tone={totals.overLimit ? "danger" : undefined} />
      </div>

      <div className="grid lg:grid-cols-[1fr_360px] gap-4">
        <div>
          <div className="neu p-4 mb-4">
            <div className="neu-inset-sm flex items-center gap-2 px-3 py-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customers…"
                className="flex-1 bg-transparent outline-none text-sm" />
            </div>
          </div>

          {isLoading ? (
            <div className="neu p-8 text-center text-muted-foreground">Loading…</div>
          ) : filtered.length === 0 ? (
            <div className="neu p-10 text-center">
              <CreditCard className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
              <div className="text-muted-foreground">No outstanding balances.</div>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((c) => {
                const over = c.credit_limit > 0 && c.current_balance > c.credit_limit;
                return (
                  <motion.div key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="neu p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="neu-primary w-10 h-10 rounded-xl flex items-center justify-center">
                          <User className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{c.name}</div>
                          <div className="text-xs text-muted-foreground">{c.phone ?? "—"}</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={`text-lg font-bold ${over ? "text-destructive" : "text-[color:var(--warning)]"}`}>
                          {money(c.current_balance)}
                        </div>
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider">
                          limit {money(c.credit_limit)}
                        </div>
                      </div>
                      <button className="neu-pressable neu-primary px-3 py-2 text-sm font-semibold flex items-center gap-1"
                        onClick={() => { setPayFor(c); setAmount(String(c.current_balance)); }}>
                        <Plus className="h-3.5 w-3.5" /> Record
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        <div className="neu p-4 h-fit">
          <h3 className="font-semibold mb-3 text-sm">Recent repayments</h3>
          <div className="space-y-2">
            {recent.length === 0 && (
              <div className="text-xs text-muted-foreground py-4 text-center">None yet.</div>
            )}
            {recent.map((r) => (
              <div key={r.id} className="neu-inset-sm p-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium truncate">{r.customers?.name ?? "—"}</div>
                  <div className="font-bold text-[color:var(--success)]">{money(r.amount)}</div>
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-2">
                  <span className="capitalize">{r.method}</span>
                  <span>·</span>
                  <span>{dateTime(r.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {payFor && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold">Record payment</h2>
              <button onClick={() => setPayFor(null)} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
            </div>

            <div className="neu-inset-sm p-3 mb-4">
              <div className="font-semibold">{payFor.name}</div>
              <div className="text-xs text-muted-foreground">Owes {money(payFor.current_balance)}</div>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); record.mutate(); }} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Amount</label>
                <input required type="number" step="0.01" className="neu-input" value={amount}
                  onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Method</label>
                <div className="grid grid-cols-4 gap-2">
                  {(["cash", "mpesa", "card", "bank_transfer"] as PayMethod[]).map((m) => (
                    <button type="button" key={m} onClick={() => setMethod(m)}
                      className={`neu-pressable py-2 text-xs capitalize ${method === m ? "neu-primary" : ""}`}>
                      {m === "cash" ? <Banknote className="h-3 w-3 mx-auto mb-0.5" /> :
                       m === "mpesa" ? <Smartphone className="h-3 w-3 mx-auto mb-0.5" /> :
                       <CreditCard className="h-3 w-3 mx-auto mb-0.5" />}
                      {m.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Reference</label>
                <input className="neu-input" value={reference} onChange={(e) => setReference(e.target.value)}
                  placeholder={method === "mpesa" ? "M-Pesa code" : "Optional"} />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notes</label>
                <textarea className="neu-input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPayFor(null)} className="neu-pressable px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={record.isPending}
                  className="neu-pressable neu-primary px-4 py-2 text-sm font-semibold">
                  {record.isPending ? "Saving…" : "Record payment"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" | "danger" }) {
  return (
    <div className="neu p-5">
      <div className={`text-2xl font-bold tracking-tight ${
        tone === "warning" ? "text-[color:var(--warning)]" :
        tone === "danger" ? "text-destructive" : ""
      }`}>{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </div>
  );
}
