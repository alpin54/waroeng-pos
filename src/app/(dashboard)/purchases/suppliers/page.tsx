import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { Button } from "@/components/ui/button"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { supplierColumns } from "@/features/suppliers/columns"
import { SupplierFormDialog } from "@/features/suppliers/supplier-form-dialog"

export default async function SuppliersPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { data: suppliers, error } = await supabase
    .from("suppliers")
    .select("id, name, phone, address, notes, is_active")
    .order("name")

  return (
    <div>
      <PageHeader
        title="Supplier"
        description="Kelola data supplier untuk pembelian ayam dan bahan baku"
        breadcrumbs={[
          { label: "Pembelian", href: "/purchases" },
          { label: "Supplier" },
        ]}
        actions={
          <SupplierFormDialog
            trigger={
              <Button>
                <Plus className="size-4" />
                Tambah Supplier
              </Button>
            }
          />
        }
      />
      {error ? (
        <p className="text-sm text-destructive">Gagal memuat data supplier: {error.message}</p>
      ) : (
        <DataTable columns={supplierColumns} data={suppliers ?? []} emptyMessage="Belum ada supplier." />
      )}
    </div>
  )
}
