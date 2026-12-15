import { PageHeader } from "@/components/shared/page-header"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { RecipeEditor, type RecipeEditorData, type RecipeLine } from "@/features/products/recipe-editor"

type RawRecipe = {
  product_id: string
  variant_id: string | null
  created_at: string
  product_recipe_items: {
    id: string
    inventory_item_id: string
    quantity: number | string
    unit_id: string
    applies_to_order_types: RecipeLine["applies_to_order_types"]
  }[]
}

export default async function ProductRecipesPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const { product } = await searchParams
  const supabase = await createClient()

  const [productsRes, recipesRes, itemsRes, unitsRes, conversionsRes, balancesRes] = await Promise.all([
    supabase.from("products").select("id, name, sku, product_variants(id, name, is_active)").order("name"),
    supabase
      .from("product_recipes")
      .select("product_id, variant_id, created_at, product_recipe_items(id, inventory_item_id, quantity, unit_id, applies_to_order_types)")
      .eq("is_active", true)
      .order("created_at"),
    supabase.from("inventory_items").select("id, name, sku, base_unit_id").eq("is_active", true).order("name"),
    supabase.from("units").select("id, code").order("code"),
    supabase.from("unit_conversions").select("from_unit_id, to_unit_id, factor"),
    supabase.from("inventory_balances").select("inventory_item_id, quantity_on_hand, average_unit_cost"),
  ])

  // Weighted average cost per item across all locations (estimate only).
  const costAgg = new Map<string, { qty: number; value: number; last: number }>()
  for (const b of balancesRes.data ?? []) {
    const qty = Number(b.quantity_on_hand)
    const cost = Number(b.average_unit_cost)
    const agg = costAgg.get(b.inventory_item_id) ?? { qty: 0, value: 0, last: 0 }
    agg.qty += qty
    agg.value += qty * cost
    agg.last = Math.max(agg.last, cost)
    costAgg.set(b.inventory_item_id, agg)
  }

  const recipes: RecipeEditorData["recipes"] = {}
  for (const r of (recipesRes.data ?? []) as RawRecipe[]) {
    const key = `${r.product_id}:${r.variant_id ?? ""}`
    if (recipes[key]) continue // checkout uses the oldest active recipe
    recipes[key] = r.product_recipe_items.map((i) => ({
      key: i.id,
      inventory_item_id: i.inventory_item_id,
      quantity: Number(i.quantity),
      unit_id: i.unit_id,
      applies_to_order_types: i.applies_to_order_types,
    }))
  }

  const data: RecipeEditorData = {
    products: (productsRes.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      variants: ((p.product_variants ?? []) as { id: string; name: string; is_active: boolean }[])
        .filter((v) => v.is_active)
        .sort((a, b) => a.name.localeCompare(b.name, "id")),
    })),
    recipes,
    items: (itemsRes.data ?? []).map((i) => {
      const agg = costAgg.get(i.id)
      return { ...i, unit_cost: agg ? (agg.qty > 0 ? agg.value / agg.qty : agg.last) : 0 }
    }),
    units: unitsRes.data ?? [],
    conversions: (conversionsRes.data ?? []).map((c) => ({ ...c, factor: Number(c.factor) })),
  }

  const selected = data.products.some((p) => p.id === product) ? product! : (data.products[0]?.id ?? null)

  return (
    <div>
      <PageHeader
        title="Resep Produk"
        description="Bahan baku yang dipotong dari stok outlet setiap kali produk terjual"
        breadcrumbs={[{ label: "Produk", href: "/products" }, { label: "Resep Produk" }]}
      />
      <RecipeEditor key={selected ?? "none"} data={data} productId={selected} />
    </div>
  )
}
