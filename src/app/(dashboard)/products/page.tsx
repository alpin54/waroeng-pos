import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { ProductFormDialog } from "@/features/products/product-form-dialog"
import { ProductsTable, type ProductRow } from "@/features/products/products-table"

type RawProduct = {
  id: string
  name: string
  sku: string
  barcode: string | null
  description: string | null
  image_url: string | null
  category_id: string | null
  selling_price: number | string
  is_active: boolean
  categories: { name: string } | { name: string }[] | null
  product_outlets: { outlet_id: string; is_available: boolean }[]
  product_outlet_prices: { outlet_id: string; selling_price: number | string }[]
  product_variants: { id: string; name: string; price_delta: number | string; is_active: boolean }[]
}

type CostRow = { product_id: string; variant_id: string | null; dine_in_cost: number | string; has_recipe: boolean }

export default async function ProductsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const supabase = await createClient()

  const [productsRes, categoriesRes, outletsRes, costsRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        `id, name, sku, barcode, description, image_url, category_id, selling_price, is_active,
         categories(name),
         product_outlets(outlet_id, is_available),
         product_outlet_prices(outlet_id, selling_price),
         product_variants(id, name, price_delta, is_active)`
      )
      .order("name"),
    supabase.from("categories").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("outlets").select("id, name").eq("is_active", true).eq("is_central_warehouse", false).order("code"),
    supabase.rpc("product_cost_estimates"),
  ])

  const outlets = outletsRes.data ?? []
  const costs = new Map(
    ((costsRes.data ?? []) as CostRow[]).map((c) => [
      `${c.product_id}:${c.variant_id ?? ""}`,
      { hpp: Number(c.dine_in_cost), hasRecipe: c.has_recipe },
    ])
  )

  const products: ProductRow[] = ((productsRes.data ?? []) as RawProduct[]).map((p) => {
    const price = Number(p.selling_price)
    const base = costs.get(`${p.id}:`)
    const variants = [...p.product_variants].sort((a, b) => a.name.localeCompare(b.name, "id"))
    const available = p.product_outlets.filter((o) => o.is_available).length
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      categoryId: p.category_id,
      categoryName: one(p.categories)?.name ?? null,
      price,
      isActive: p.is_active,
      hpp: base?.hpp ?? null,
      hasRecipe: base?.hasRecipe ?? false,
      outletNote:
        p.product_outlets.length === 0
          ? null
          : `Tersedia di ${available} dari ${outlets.length} outlet${p.product_outlet_prices.length ? " · ada harga khusus" : ""}`,
      variants: variants.map((v) => {
        const c = costs.get(`${p.id}:${v.id}`)
        return {
          id: v.id,
          name: v.name,
          price: price + Number(v.price_delta),
          isActive: v.is_active,
          hpp: c?.hpp ?? null,
          hasRecipe: c?.hasRecipe ?? false,
        }
      }),
      form: {
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode ?? "",
        category_id: p.category_id ?? "",
        description: p.description ?? "",
        image_url: p.image_url ?? "",
        selling_price: price,
        is_active: p.is_active,
        restrict_outlets: p.product_outlets.length > 0,
        outlets: p.product_outlets.map((o) => ({
          outlet_id: o.outlet_id,
          is_available: o.is_available,
          selling_price: (() => {
            const override = p.product_outlet_prices.find((pp) => pp.outlet_id === o.outlet_id)
            return override ? Number(override.selling_price) : null
          })(),
        })),
        variants: variants.map((v) => ({
          id: v.id,
          name: v.name,
          price_delta: Number(v.price_delta),
          is_active: v.is_active,
        })),
      },
    }
  })

  const options = { categories: categoriesRes.data ?? [], outlets }

  return (
    <div>
      <PageHeader
        title="Daftar Produk"
        description="Menu yang dijual di POS beserta harga, varian, dan estimasi HPP"
        breadcrumbs={[{ label: "Produk", href: "/products" }, { label: "Daftar Produk" }]}
        actions={
          <ProductFormDialog
            options={options}
            trigger={
              <Button>
                <Plus className="size-4" />
                Tambah Produk
              </Button>
            }
          />
        }
      />
      {productsRes.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat produk. Muat ulang halaman atau hubungi admin.
        </p>
      ) : (
        <ProductsTable products={products} options={options} />
      )}
    </div>
  )
}
