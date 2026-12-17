"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import {
  appSettingsSchema,
  createUserSchema,
  outletFormSchema,
  paymentMethodSchema,
  resetPasswordSchema,
  updateUserSchema,
  type AppSettingsInput,
  type CreateUserInput,
  type OutletFormInput,
  type PaymentMethodInput,
  type UpdateUserInput,
} from "@/lib/validations/settings"

const invalid = (issues: { message: string }[]) => ({ ok: false as const, error: issues[0]?.message ?? "Data tidak valid" })

async function managerClient() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return createClient()
}

// ------------------------------------------------------------- outlets

export async function saveOutlet(input: OutletFormInput): Promise<ActionResult<{ created: boolean }>> {
  const parsed = outletFormSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const supabase = await managerClient()
  const { data, error } = await supabase.rpc("save_outlet", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }
  revalidatePath("/settings/outlets")
  revalidatePath("/", "layout")
  return { ok: true, data: { created: Boolean((data as { created: boolean }).created) } }
}

// --------------------------------------------------------------- users
// Every user change is authorized by the database (as the acting user)
// before the service-role Auth admin API is touched.

export async function createUser(input: CreateUserInput): Promise<ActionResult<{ id: string }>> {
  const parsed = createUserSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const { email, password, ...profile } = parsed.data
  const supabase = await managerClient()

  const check = await supabase.rpc("authorize_user_creation", { p_role: profile.role, p_outlet_ids: profile.outlet_ids })
  if (check.error) return { ok: false, error: toUserMessage(check.error) }

  const admin = createAdminClient()
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: profile.full_name },
    app_metadata: { role: profile.role },
  })
  if (created.error || !created.data.user) {
    const msg = created.error?.message ?? ""
    return {
      ok: false,
      error: /already|registered|exists/i.test(msg) ? "Email sudah terdaftar" : "Gagal membuat akun. Silakan coba lagi.",
    }
  }

  const userId = created.data.user.id
  const setup = await supabase.rpc("setup_new_user", { p_user_id: userId, p_payload: profile })
  if (setup.error) {
    // Roll back so a half-created account is never left behind.
    await admin.auth.admin.deleteUser(userId)
    return { ok: false, error: toUserMessage(setup.error) }
  }

  revalidatePath("/settings/users")
  return { ok: true, data: { id: userId } }
}

export async function updateUser(input: UpdateUserInput): Promise<ActionResult> {
  const parsed = updateUserSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const { id, ...payload } = parsed.data
  const supabase = await managerClient()

  const { data, error } = await supabase.rpc("update_user_access", { p_user_id: id, p_payload: payload })
  if (error) return { ok: false, error: toUserMessage(error) }

  // Keep the auth layer in step: block sign-in for deactivated accounts and
  // mirror the role in app metadata (profiles stay the source of truth).
  const result = data as { active_changed: boolean; is_active: boolean }
  const admin = createAdminClient()
  const sync = await admin.auth.admin.updateUserById(id, {
    app_metadata: { role: payload.role },
    ...(result.active_changed ? { ban_duration: result.is_active ? "none" : "876000h" } : {}),
  })
  revalidatePath("/settings/users")
  if (sync.error) {
    return {
      ok: false,
      error: "Data pengguna tersimpan, tetapi status login belum tersinkron. Simpan ulang untuk mencoba lagi.",
    }
  }
  return { ok: true, data: undefined }
}

export async function resetUserPassword(input: { id: string; password: string }): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const supabase = await managerClient()

  const check = await supabase.rpc("authorize_password_reset", { p_user_id: parsed.data.id })
  if (check.error) return { ok: false, error: toUserMessage(check.error) }

  const { error } = await createAdminClient().auth.admin.updateUserById(parsed.data.id, { password: parsed.data.password })
  if (error) return { ok: false, error: "Gagal mengatur ulang kata sandi. Silakan coba lagi." }
  return { ok: true, data: undefined }
}

// ------------------------------------------------------------ settings

export async function saveAppSettings(input: AppSettingsInput): Promise<ActionResult<{ changed: number }>> {
  const parsed = appSettingsSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const session = await getSessionUser()
  assertRole(session, ["owner"])
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("update_app_settings", { p_values: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }
  revalidatePath("/settings/system")
  revalidatePath("/pos")
  return { ok: true, data: { changed: Number((data as { changed: number }).changed) } }
}

export async function savePaymentMethod(input: PaymentMethodInput): Promise<ActionResult> {
  const parsed = paymentMethodSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error.issues)
  const session = await getSessionUser()
  assertRole(session, ["owner"])
  const supabase = await createClient()
  const { error } = await supabase.rpc("save_payment_method", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }
  revalidatePath("/settings/system")
  revalidatePath("/pos")
  return { ok: true, data: undefined }
}
