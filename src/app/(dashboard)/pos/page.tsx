import { getSessionUser, assertRole } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { POSPage } from "@/features/pos/pos-page"
import { redirect } from "next/navigation"

export default async function POSCashierPage() {
  const session = await getSessionUser()
  assertRole(session, ["cashier", "admin", "owner"])

  const supabase = await createClient()

  // Get user's outlet
  let outletId = session.outletIds[0]

  if (!outletId) {
    redirect("/dashboard")
  }

  // Fetch data
  const [
    { data: products },
    { data: categories },
    { data: locations },
  ] = await Promise.all([
    supabase
      .from("products")
      .select(
        `
        id,
        name,
        base_selling_price,
        active,
        category:categories(name)
      `
      )
      .eq("active", true)
      .order("name"),
    supabase
      .from("categories")
      .select("id, name")
      .eq("active", true)
      .order("name"),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("active", true),
  ])

  const normalizedProducts = (products ?? []).map((p: any) => {
    const category = Array.isArray(p.category) ? p.category[0] : p.category
    return { ...p, category }
  })

  return (
    <div className="h-screen flex flex-col p-4">
      <div className="mb-4">
        <h1 className="text-2xl font-bold">POS Kasir</h1>
        <p className="text-sm text-muted-foreground">Proses penjualan dan pembayaran</p>
      </div>
      <POSPage
        products={normalizedProducts}
        categories={categories || []}
        outletId={outletId}
        userId={session.id}
        locations={locations || []}
      />
    </div>
  )
}
