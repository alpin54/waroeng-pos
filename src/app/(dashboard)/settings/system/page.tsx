import { PageHeader } from "@/components/shared/page-header"
import { GeneralSettingsForm, PaymentMethodsCard } from "@/features/settings/system-settings"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import type { PaymentMethodInput } from "@/lib/validations/settings"

export default async function SystemSettingsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner"])
  const supabase = await createClient()

  const [settingsRes, methodsRes] = await Promise.all([
    supabase.from("app_settings").select("key, value"),
    supabase.from("payment_methods").select("id, code, name, type, is_active, sort_order").order("sort_order").order("name"),
  ])
  const values = new Map((settingsRes.data ?? []).map((s) => [s.key as string, s.value as unknown]))
  const initial = {
    "business.name": typeof values.get("business.name") === "string" ? (values.get("business.name") as string) : "Ayam Penyet",
    "pos.require_open_shift": values.get("pos.require_open_shift") !== false,
    "pos.max_held_orders": Number(values.get("pos.max_held_orders") ?? 30),
    "pos.service_charge_percent": Number(values.get("pos.service_charge_percent") ?? 0),
    "pos.tax_percent": Number(values.get("pos.tax_percent") ?? 0),
    "pos.cashier_max_discount_percent": Number(values.get("pos.cashier_max_discount_percent") ?? 100),
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pengaturan Sistem"
        description="Pengaturan yang berlaku untuk seluruh usaha. Hanya owner yang dapat mengubahnya."
        breadcrumbs={[{ label: "Pengaturan" }, { label: "Pengaturan Sistem" }]}
      />
      {settingsRes.error || methodsRes.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat pengaturan. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <GeneralSettingsForm initial={initial} />
          <PaymentMethodsCard methods={(methodsRes.data ?? []) as (PaymentMethodInput & { id: string })[]} />
        </div>
      )}
    </div>
  )
}
