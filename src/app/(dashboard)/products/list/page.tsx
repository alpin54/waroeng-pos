import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
import { ProductCreateButton } from "@/features/products/product-create-button"
import { formatCurrency } from "@/lib/utils/format"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"

export default async function ProductsListPage() {
  await getSessionUser()
  const supabase = await createClient()

  const [{ data: categories }, { data: products }] = await Promise.all([
    supabase.from("categories").select("id, name").eq("active", true).order("name"),
    supabase
      .from("products")
      .select(
        `
        id,
        name,
        sku,
        base_selling_price,
        active,
        category:categories(name)
      `
      )
      .order("name"),
  ])

  const normalizedProducts = (products ?? []).map((p: any) => {
    const category = Array.isArray(p.category) ? p.category[0] : p.category
    return { ...p, category }
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daftar Produk"
        description="Kelola produk yang dijual di outlet"
        breadcrumbs={[
          { label: "Produk", href: "/products" },
          { label: "Daftar Produk" },
        ]}
        actions={<ProductCreateButton categories={categories || []} />}
      />

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama Produk</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Kategori</TableHead>
              <TableHead className="text-right">Harga Jual</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {normalizedProducts.length > 0 ? (
              normalizedProducts.map((p: any) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="font-mono text-sm">{p.sku}</TableCell>
                  <TableCell>{p.category?.name}</TableCell>
                  <TableCell className="text-right font-medium">
                    {formatCurrency(p.base_selling_price)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.active ? "default" : "secondary"}>
                      {p.active ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                  Belum ada produk
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
