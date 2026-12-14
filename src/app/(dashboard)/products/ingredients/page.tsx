import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { Button } from "@/components/ui/button"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { makeInventoryItemColumns } from "@/features/inventory-items/columns"
import { ItemFormDialog } from "@/features/inventory-items/item-form-dialog"

export default async function IngredientsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const [{ data: items, error }, { data: units }] = await Promise.all([
    supabase
      .from("inventory_items")
      .select("id, sku, name, type, min_stock_threshold, is_active, base_unit_id, notes, base_unit:units(code)")
      .order("name"),
    supabase.from("units").select("id, code, name").order("code"),
  ])

  const unitOptions = units ?? []
  const normalizedItems = (items ?? []).map((item) => ({
    ...item,
    base_unit: Array.isArray(item.base_unit) ? item.base_unit[0] ?? null : item.base_unit,
  }))

  return (
    <div>
      <PageHeader
        title="Bahan Baku & Inventory Item"
        description="Kelola seluruh item inventory: bahan baku, bagian ayam, kemasan, dan perlengkapan"
        breadcrumbs={[{ label: "Produk", href: "/products" }, { label: "Bahan Baku" }]}
        actions={
          <ItemFormDialog
            units={unitOptions}
            trigger={
              <Button>
                <Plus className="size-4" />
                Tambah Item
              </Button>
            }
          />
        }
      />
      {error ? (
        <p className="text-sm text-destructive">Gagal memuat data item: {error.message}</p>
      ) : (
        <DataTable columns={makeInventoryItemColumns(unitOptions)} data={normalizedItems} emptyMessage="Belum ada item inventory." />
      )}
    </div>
  )
}
