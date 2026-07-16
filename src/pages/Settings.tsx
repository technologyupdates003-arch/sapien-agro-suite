import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, Building2, Tag, User as UserIcon, Save, Car } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { useAuth } from "@/lib/auth";

type Tab = "profile" | "branches" | "categories" | "vehicles";

export default function Settings() {
  const { profile, refresh, hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(["admin", "super_admin"]);
  const [tab, setTab] = useState<Tab>("profile");

  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader title="Settings" subtitle="Profile, branches and product categories" />

      <div className="flex gap-2 mb-6 flex-wrap">
        {([
          { key: "profile", label: "Profile", icon: UserIcon },
          { key: "branches", label: "Branches", icon: Building2 },
          { key: "categories", label: "Categories", icon: Tag },
          { key: "vehicles", label: "Vehicles", icon: Car },
        ] as { key: Tab; label: string; icon: any }[]).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl text-sm flex items-center gap-2 ${
              tab === t.key ? "neu-primary text-primary-foreground" : "neu-btn"
            }`}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === "profile" && <ProfilePanel profile={profile} refresh={refresh} />}
      {tab === "branches" && <BranchPanel canWrite={isAdmin} />}
      {tab === "categories" && <CategoryPanel canWrite={isAdmin || hasAnyRole(["manager"])} />}
      {tab === "vehicles" && <VehiclePanel canWrite={isAdmin || hasAnyRole(["manager"])} />}
    </div>
  );
}

function ProfilePanel({ profile, refresh }: { profile: any; refresh: () => Promise<void> }) {
  const [name, setName] = useState(profile?.full_name ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(profile?.full_name ?? "");
    setPhone(profile?.phone ?? "");
  }, [profile]);

  const save = async () => {
    if (!profile) return;
    setSaving(true);
    const { error } = await supabase.from("profiles").update({ full_name: name, phone }).eq("id", profile.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    await refresh();
    toast.success("Profile updated");
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="neu p-6 space-y-4">
      <div>
        <label className="text-xs text-muted-foreground">Full name</label>
        <input className="neu-input w-full px-4 py-2.5 mt-1" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">Phone</label>
        <input className="neu-input w-full px-4 py-2.5 mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">Email</label>
        <input disabled className="neu-input w-full px-4 py-2.5 mt-1 opacity-70" value={profile?.email ?? ""} />
      </div>
      <button disabled={saving} onClick={save} className="neu-primary text-primary-foreground px-5 py-2.5 rounded-xl flex items-center gap-2">
        <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save changes"}
      </button>
    </motion.div>
  );
}

function BranchPanel({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState({ name: "", address: "", phone: "" });

  const load = async () => {
    const { data } = await supabase.from("branches").select("*").order("name");
    setRows(data ?? []);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!form.name.trim()) return toast.error("Name required");
    const { error } = await supabase.from("branches").insert(form);
    if (error) return toast.error(error.message);
    toast.success("Branch added");
    setForm({ name: "", address: "", phone: "" });
    load();
  };
  const remove = async (id: string) => {
    if (!confirm("Delete this branch?")) return;
    const { error } = await supabase.from("branches").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    load();
  };

  return (
    <div className="space-y-4">
      {canWrite && (
        <div className="neu p-4 grid md:grid-cols-4 gap-3">
          <input className="neu-input px-3 py-2 text-sm" placeholder="Branch name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="neu-input px-3 py-2 text-sm" placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input className="neu-input px-3 py-2 text-sm" placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <button onClick={add} className="neu-primary text-primary-foreground rounded-xl flex items-center justify-center gap-2 text-sm">
            <Plus className="h-4 w-4" /> Add branch
          </button>
        </div>
      )}
      <div className="neu p-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground border-b border-border">
              <th className="py-2 px-3">Name</th>
              <th className="py-2 px-3">Address</th>
              <th className="py-2 px-3">Phone</th>
              {canWrite && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} className="border-b border-border/50">
                <td className="py-2 px-3 font-medium">{b.name}</td>
                <td className="py-2 px-3">{b.address ?? "—"}</td>
                <td className="py-2 px-3">{b.phone ?? "—"}</td>
                {canWrite && (
                  <td className="py-2 px-3 text-right">
                    <button onClick={() => remove(b.id)} className="neu-btn p-2 rounded-lg text-[color:var(--destructive)]">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CategoryPanel({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const [name, setName] = useState("");

  const load = async () => {
    const { data } = await supabase.from("product_categories").select("*").order("name");
    setRows(data ?? []);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!name.trim()) return;
    const { error } = await supabase.from("product_categories").insert({ name });
    if (error) return toast.error(error.message);
    toast.success("Category added");
    setName(""); load();
  };
  const remove = async (id: string) => {
    if (!confirm("Delete this category?")) return;
    const { error } = await supabase.from("product_categories").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    load();
  };

  return (
    <div className="space-y-4">
      {canWrite && (
        <div className="neu p-4 flex gap-2">
          <input className="neu-input flex-1 px-3 py-2 text-sm" placeholder="Category name" value={name} onChange={(e) => setName(e.target.value)} />
          <button onClick={add} className="neu-primary text-primary-foreground px-4 rounded-xl flex items-center gap-2 text-sm">
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
      )}
      <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
        {rows.map((c) => (
          <div key={c.id} className="neu p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-primary" />
              <span className="font-medium text-sm">{c.name}</span>
            </div>
            {canWrite && (
              <button onClick={() => remove(c.id)} className="text-[color:var(--destructive)] p-1">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
