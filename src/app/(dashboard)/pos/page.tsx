import { Clock, Store } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { parseHeldCart } from "@/features/pos/held-order-utils"
import { PosScreen } from "@/features/pos/pos-page"
import { OpenShiftCard } from "@/features/shifts/open-shift-form"
import { ShiftBar } from "@/features/shifts/shift-bar"
import type { OpenShiftInfo } from "@/features/shifts/types"
import type {
  HeldOrderSummary,
  PaymentMethodOption,
  PosAvailability,
  PosCategory,
  PosOutlet,
  PosProduct,
} from "@/features/pos/types"
import type { OrderType, PosCharges } from "@/stores/pos-cart-store"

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

type RawHeldOrder = {
  id: string
  label: string | null
  order_type: OrderType
  table_number: string | null
  item_count: number
  cashier_id: string
  created_at: string
  cart_snapshot: unknown
}

type RawShift = {
  id: string
  outlet_id: string
  opening_cash: number | string
  opened_at: string
  outlets: { name: string } | { name: string }[] | null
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

  const [productsRes, categoriesRes, methodsRes, availabilityRes, shiftRes, settingRes, heldRes] = await Promise.all([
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
    // At most one open shift per user (unique index), at any outlet.
    supabase
      .from("cashier_shifts")
      .select("id, outlet_id, opening_cash, opened_at, outlets(name)")
      .eq("cashier_id", session.id)
      .eq("status", "open")
      .maybeSingle(),
    supabase
      .from("app_settings")
      .select("key, value")
      .in("key", ["pos.require_open_shift", "pos.service_charge_percent", "pos.tax_percent", "pos.cashier_max_discount_percent"]),
    supabase
      .from("held_orders")
      .select("id, label, order_type, table_number, item_count, cashier_id, created_at, cart_snapshot")
      .eq("outlet_id", outlet.id)
      .eq("status", "held")
      .order("created_at")
      .limit(100),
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

  const heldRows = (heldRes.data ?? []) as RawHeldOrder[]
  const heldNames = new Map<string, string>()
  const otherHolders = [...new Set(heldRows.map((h) => h.cashier_id))].filter((id) => id !== session.id)
  if (otherHolders.length) {
    const { data: names } = await supabase.from("v_staff_names").select("id, full_name").in("id", otherHolders)
    for (const n of names ?? []) heldNames.set(n.id, n.full_name)
  }
  const heldOrders: HeldOrderSummary[] = heldRows.map((h) => ({
    id: h.id,
    label: h.label,
    orderType: h.order_type,
    tableNumber: h.table_number,
    itemCount: h.item_count,
    heldBy: heldNames.get(h.cashier_id) ?? "-",
    heldByMe: h.cashier_id === session.id,
    heldAt: h.created_at,
    ...parseHeldCart(h.cart_snapshot),
  }))

  const shiftRow = shiftRes.data as RawShift | null
  const shift: OpenShiftInfo | null = shiftRow
    ? {
        id: shiftRow.id,
        outletId: shiftRow.outlet_id,
        outletName: one(shiftRow.outlets)?.name ?? "",
        openingCash: Number(shiftRow.opening_cash),
        openedAt: shiftRow.opened_at,
      }
    : null
  const setting = new Map((settingRes.data ?? []).map((r) => [r.key as string, r.value as unknown]))
  const requireShift = setting.get("pos.require_open_shift") !== false
  const num = (key: string, fallback: number) => {
    const v = Number(setting.get(key))
    return Number.isFinite(v) ? v : fallback
  }
  const cap = num("pos.cashier_max_discount_percent", 100)
  const charges: PosCharges = {
    servicePercent: num("pos.service_charge_percent", 0),
    taxPercent: num("pos.tax_percent", 0),
    maxDiscountPercent: session.profile.role === "cashier" && cap < 100 ? cap : null,
  }
  const shiftHere = shift?.outletId === outlet.id ? shift : null
  const shiftElsewhere = shift && !shiftHere ? shift : null

  let gate: React.ReactNode = null
  if (shiftElsewhere) {
    const canSwitch = outlets.some((o) => o.id === shiftElsewhere.outletId)
    gate = (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border p-6 text-center">
        <Clock className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm">
          Shift Anda masih terbuka di <span className="font-medium">{shiftElsewhere.outletName}</span>. Tutup shift
          tersebut sebelum bertransaksi di {outlet.name}.
        </p>
        {canSwitch ? (
          <Button asChild variant="outline">
            <Link href={`/pos?outlet=${shiftElsewhere.outletId}`}>Ke {shiftElsewhere.outletName}</Link>
          </Button>
        ) : null}
      </div>
    )
  } else if (!shiftHere && requireShift) {
    gate = <OpenShiftCard outletId={outlet.id} outletName={outlet.name} />
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-semibold tracking-tight">POS Kasir</h1>
          <p className="text-sm text-muted-foreground">{outlet.name}</p>
        </div>
        {shiftHere ? <ShiftBar shift={shiftHere} /> : null}
      </div>
      {gate && outlets.length > 1 ? (
        <div className="flex flex-wrap gap-2" aria-label="Pilih outlet">
          {outlets.map((o) => (
            <Button key={o.id} asChild size="sm" variant={o.id === outlet.id ? "default" : "outline"}>
              <Link href={`/pos?outlet=${o.id}`}>{o.name}</Link>
            </Button>
          ))}
        </div>
      ) : null}
      {gate ?? (
        <PosScreen
          key={outlet.id}
          outlet={outlet}
          outlets={outlets}
          products={products}
          categories={categories}
          availability={availability}
          paymentMethods={paymentMethods}
          shiftId={shiftHere?.id ?? null}
          heldOrders={heldOrders}
          charges={charges}
        />
      )}
    </div>
  )
}
