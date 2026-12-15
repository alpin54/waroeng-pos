import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { formatCurrency, formatDate, formatQuantity } from "@/lib/utils/format"
import { OtherPurchaseFormDialog } from "@/features/other-purchases/other-purchase-form-dialog"
import { PAYMENT_STATUS } from "@/features/purchases/constants"


type Ref<T> = T | T[] | null

type RawPurchase = {
  id: string
  invoice_number: string
  purchase_date: string
  total_cost: number | string
  payment_status: keyof typeof PAYMENT_STATUS
  suppliers: Ref<{ name: string }>
  inventory_locations: Ref<{ name: string }>
  purchase_items: {
    id: string
    purchase_quantity: number | string
    inventory_items: Ref<{ name: string }>
    units: Ref<{ code: string }>
  }[]
}

export default async function OtherPurchasesPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const supabase = await createClient()

  const [suppliers, locations, items, units, conversions, purchases] = await Promise.all([
    supabase.from("suppliers").select("id, name").eq("is_active", true).order("name"),
    supabase.from("inventory_locations").select("id, name").eq("is_active", true).order("name"),
    supabase
      .from("inventory_items")
      .select("id, name, sku, base_unit_id")
      .eq("is_active", true)
      .neq("type", "whole_chicken")
      .order("name"),
    supabase.from("units").select("id, code, name").order("code"),
    supabase.from("unit_conversions").select("from_unit_id, to_unit_id"),
    supabase
      .from("purchases")
      .select(
        `id, invoice_number, purchase_date, total_cost, payment_status,
         suppliers(name), inventory_locations(name),
         purchase_items(id, purchase_quantity, inventory_items(name), units(code))`
      )
      .eq("is_chicken_purchase", false)
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
  ])

  const loadError = [suppliers, locations, items, units, conversions, purchases].find((r) => r.error)?.error
  const rows = (purchases.data ?? []) as RawPurchase[]

  return (
    <div>
      <PageHeader
        title="Pembelian Lainnya"
        description="Bahan baku, bumbu, minuman, kemasan, dan perlengkapan operasional"
        breadcrumbs={[{ label: "Pembelian", href: "/purchases" }, { label: "Pembelian Lainnya" }]}
        actions={
          <OtherPurchaseFormDialog
            data={{
              suppliers: suppliers.data ?? [],
              locations: locations.data ?? [],
              items: items.data ?? [],
              units: units.data ?? [],
              conversions: conversions.data ?? [],
            }}
          />
        }
      />

      {loadError ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat data pembelian. Muat ulang halaman atau hubungi admin.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>No. Faktur</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Lokasi</TableHead>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    Belum ada pembelian. Klik “Catat Pembelian” untuk menambah stok bahan baku.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((p) => {
                  const status = PAYMENT_STATUS[p.payment_status]
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.invoice_number}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(p.purchase_date)}</TableCell>
                      <TableCell>{one(p.suppliers)?.name ?? "-"}</TableCell>
                      <TableCell>{one(p.inventory_locations)?.name ?? "-"}</TableCell>
                      <TableCell className="min-w-56 text-sm">
                        {p.purchase_items.map((item) => (
                          <div key={item.id}>
                            {one(item.inventory_items)?.name}{" "}
                            <span className="text-muted-foreground">
                              {formatQuantity(item.purchase_quantity, one(item.units)?.code)}
                            </span>
                          </div>
                        ))}
                      </TableCell>
                      <TableCell className="text-right font-medium whitespace-nowrap">
                        {formatCurrency(p.total_cost)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
