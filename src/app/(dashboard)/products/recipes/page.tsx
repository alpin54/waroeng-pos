import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
import { RecipeEditorWrapper } from "@/features/products/recipe-editor-wrapper"

export default async function ProductRecipesPage() {
  await getSessionUser()
  const supabase = await createClient()

  const [
    { data: products },
    { data: recipeItems },
    { data: inventoryItems },
    { data: units },
  ] = await Promise.all([
    supabase.from("products").select("id, name").eq("active", true).order("name"),
    supabase
      .from("product_recipe_items")
      .select(
        `
        id,
        product_id,
        inventory_item_id,
        quantity,
        unit_id,
        applies_to_order_types,
        inventory_item:inventory_items(name),
        unit:units(code)
      `
      ),
    supabase
      .from("inventory_items")
      .select("id, name")
      .eq("active", true)
      .order("name"),
    supabase.from("units").select("id, code").order("code"),
  ])

  const normalizedRecipeItems = (recipeItems ?? []).map((r: any) => {
    const inventoryItem = Array.isArray(r.inventory_item)
      ? r.inventory_item[0]
      : r.inventory_item
    const unit = Array.isArray(r.unit) ? r.unit[0] : r.unit
    return { ...r, inventory_item: inventoryItem, unit }
  })

  const recipesByProduct = normalizedRecipeItems.reduce(
    (acc: Record<string, any[]>, item: any) => {
      if (!acc[item.product_id]) {
        acc[item.product_id] = []
      }
      acc[item.product_id].push(item)
      return acc
    },
    {}
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resep Produk"
        description="Kelola bahan baku yang digunakan dalam setiap produk"
        breadcrumbs={[
          { label: "Produk", href: "/products" },
          { label: "Resep Produk" },
        ]}
      />

      <RecipeEditorWrapper
        products={products || []}
        recipesByProduct={recipesByProduct}
        inventoryItems={inventoryItems || []}
        units={units || []}
      />
    </div>
  )
}
