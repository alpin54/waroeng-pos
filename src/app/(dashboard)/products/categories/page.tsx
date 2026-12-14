import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { Button } from "@/components/ui/button"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { categoryColumns } from "@/features/categories/columns"
import { CategoryFormDialog } from "@/features/categories/category-form-dialog"

export default async function CategoriesPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { data: categories, error } = await supabase
    .from("categories")
    .select("id, name, description, sort_order, is_active")
    .order("sort_order")

  return (
    <div>
      <PageHeader
        title="Kategori Produk"
        description="Kelola kategori untuk pengelompokan produk"
        breadcrumbs={[{ label: "Produk", href: "/products" }, { label: "Kategori Produk" }]}
        actions={
          <CategoryFormDialog
            trigger={
              <Button>
                <Plus className="size-4" />
                Tambah Kategori
              </Button>
            }
          />
        }
      />
      {error ? (
        <p className="text-sm text-destructive">Gagal memuat data kategori: {error.message}</p>
      ) : (
        <DataTable columns={categoryColumns} data={categories ?? []} emptyMessage="Belum ada kategori." />
      )}
    </div>
  )
}
