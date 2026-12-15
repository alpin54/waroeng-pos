import { Store } from "lucide-react"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PosScreen } from "@/features/pos/pos-page"
import type {
  PaymentMethodOption,
  PosAvailability,
  PosCategory,
  PosOutlet,
  PosProduct,
} from "@/features/pos/types"
import type { OrderType } from "@/stores/pos-cart-store"

const DEFAULT_PAYMENT_METHODS: PaymentMethodOption[] = [
  { code: "cash", name: "Tunai", type: "cash" },
  { code: "qris", name: "QRIS", type: "qris" },
  { code: "bank_transfer", name: "Transfer Bank", type: "bank_transfer" },
  { code: "debit", name: "Debit", type: "debit" },
]

type RawProduct = {
  id: string
  name: string
  sku: string
  selling_price: number | string
  image_url: string | null
  category_id: string | null
  product_outlets: { outlet_id: string; is_available: boolean }[]
  product_outlet_prices: { outlet_id: string; selling_price: number | string }[]
  product_variants: { id: string; name: string; price_delta: number | string; is_active: boolean }[]
}

export default async function PosPage({ searchParams }: { searchParams: Promise<{ outlet?: string }> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const { outlet: requestedOutlet } = await searchParams

  const supabase = await createClient()

  let outletQuery = supabase
    .from("outlets")
    .select("id, code, name, address, phone, receipt_footer_message")
    .eq("is_active", true)
    .eq("is_central_warehouse", false)
    .order("code")
  if (session.profile.role !== "owner") {
    outletQuery = outletQuery.in("id", session.outletIds.length ? session.outletIds : ["00000000-0000-0000-0000-000000000000"])
  }
  const { data: outletRows } = await outletQuery

  const outlets: PosOutlet[] = (outletRows ?? []).map((o) => ({
    id: o.id,
    code: o.code,
    name: o.name,
    address: o.address,
    phone: o.phone,
    receiptFooter: o.receipt_footer_message,
  }))

  if (outlets.length === 0) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-3 text-center">
        <Store className="size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-lg font-semibold">Belum ada outlet</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          Akun Anda belum ditugaskan ke outlet penjualan mana pun. Hubungi admin untuk mengatur akses outlet.
        </p>
      </div>
    )
  }

  const outlet = outlets.find((o) => o.id === requestedOutlet) ?? outlets[0]

  const [productsRes, categoriesRes, methodsRes, availabilityRes, shiftRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        `id, name, sku, selling_price, image_url, category_id,
         product_outlets(outlet_id, is_available),
         product_outlet_prices(outlet_id, selling_price),
         product_variants(id, name, price_delta, is_active)`
      )
      .eq("is_active", true)
      .order("name"),
    supabase.from("categories").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("payment_methods").select("code, name, type").eq("is_active", true).order("sort_order"),
    supabase.rpc("pos_product_availability", { p_outlet_id: outlet.id }),
    supabase
      .from("cashier_shifts")
      .select("id")
      .eq("outlet_id", outlet.id)
      .eq("cashier_id", session.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const products: PosProduct[] = ((productsRes.data ?? []) as RawProduct[])
    .filter((p) => {
      // No outlet rules = sold everywhere; otherwise it must be enabled here.
      if (p.product_outlets.length === 0) return true
      return p.product_outlets.some((po) => po.outlet_id === outlet.id && po.is_available)
    })
    .map((p) => {
      const override = p.product_outlet_prices.find((pp) => pp.outlet_id === outlet.id)
      const price = Number(override?.selling_price ?? p.selling_price)
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        price,
        imageUrl: p.image_url,
        categoryId: p.category_id,
        variants: p.product_variants
          .filter((v) => v.is_active)
          .map((v) => ({ id: v.id, name: v.name, price: price + Number(v.price_delta) }))
          .sort((a, b) => a.name.localeCompare(b.name, "id")),
      }
    })

  const usedCategories = new Set(products.map((p) => p.categoryId))
  const categories: PosCategory[] = (categoriesRes.data ?? []).filter((c) => usedCategories.has(c.id))

  const availability: PosAvailability = {}
  for (const row of (availabilityRes.data ?? []) as {
    product_id: string
    variant_id: string | null
    for_order_type: OrderType
    available_quantity: number | string | null
  }[]) {
    if (row.available_quantity === null) continue
    const key = `${row.product_id}:${row.variant_id ?? ""}`
    availability[key] = { ...availability[key], [row.for_order_type]: Math.max(0, Number(row.available_quantity)) }
  }

  const paymentMethods = (methodsRes.data?.length ? methodsRes.data : DEFAULT_PAYMENT_METHODS) as PaymentMethodOption[]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">POS Kasir</h1>
        <p className="text-sm text-muted-foreground">{outlet.name}</p>
      </div>
      <PosScreen
        key={outlet.id}
        outlet={outlet}
        outlets={outlets}
        products={products}
        categories={categories}
        availability={availability}
        paymentMethods={paymentMethods}
        shiftId={shiftRes.data?.id ?? null}
      />
    </div>
  )
}
