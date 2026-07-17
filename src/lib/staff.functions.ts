import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type AppRole = "super_admin" | "admin" | "manager" | "cashier" | "distributor" | "driver";

interface CreateStaffInput {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  role: AppRole;
  branch_id?: string | null;
}

function validate(input: unknown): CreateStaffInput {
  const i = input as CreateStaffInput;
  if (!i?.full_name?.trim()) throw new Error("Full name required");
  if (!i?.email?.trim()) throw new Error("Email required");
  if (!i?.phone?.trim()) throw new Error("Phone required");
  if (!i?.password || i.password.length < 6) throw new Error("Password must be at least 6 characters");
  if (!i?.role) throw new Error("Role required");
  return {
    full_name: i.full_name.trim(),
    email: i.email.trim().toLowerCase(),
    phone: i.phone.trim(),
    password: i.password,
    role: i.role,
    branch_id: i.branch_id || null,
  };
}

export const createStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(validate)
  .handler(async ({ data, context }) => {
    // Verify caller is admin/super_admin
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    const { data: isSuper } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin && !isSuper) throw new Error("Forbidden: admin only");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.full_name, phone: data.phone },
    });
    if (error) throw new Error(error.message);
    const newId = created.user?.id;
    if (!newId) throw new Error("User creation failed");

    // handle_new_user trigger already inserted profile + default role.
    // Override with requested role + branch.
    await supabaseAdmin.from("profiles")
      .update({ full_name: data.full_name, phone: data.phone, branch_id: data.branch_id ?? null })
      .eq("id", newId);

    // Replace default role with requested role
    await supabaseAdmin.from("user_roles").delete().eq("user_id", newId);
    const { error: roleErr } = await supabaseAdmin.from("user_roles").insert({ user_id: newId, role: data.role });
    if (roleErr) throw new Error(roleErr.message);

    return { id: newId };
  });
