import { PageHeader } from "@/components/shared/page-header"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { StockTransferFormDialog } from "@/features/stock-transfer/stock-transfer-form-dialog"
import { TransfersTable } from "@/features/stock-transfer/transfers-table"
import type { StockMap, TransferRow, TransferStatus } from "@/features/stock-transfer/types"

type Named = { name: string } | { name: string }[] | null
type Person = { full_name: string } | { full_name: string }[] | null

type UnitRef = { code: string } | { code: string }[] | null
type ItemRef = { name: string; units: UnitRef }

type RawTransfer = {
  id: string
  transfer_number: string
  transfer_date: string
  status: TransferStatus
  notes: string | null
  cancel_reason: string | null
  source_location_id: string
  destination_location_id: string
  dispatched_at: string | null
  received_at: string | null
  source: Named
  destination: Named
  requester: Person
  receiver: Person
  stock_transfer_items: {
    id: string
    inventory_item_id: string
    quantity_sent: number | string
    quantity_received: number | string | null
    unit_cost: number | string
    notes: string | null
    inventory_items: ItemRef | ItemRef[] | null
  }[]
}

type RawItem = {
  id: string
  name: string
  sku: string
  units: { code: string } | { code: string }[] | null
}

export default async function StockTransfersPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()

  const [transfersRes, locationsRes, itemsRes, balancesRes] = await Promise.all([
    supabase
      .from("stock_transfers")
      .select(
        `id, transfer_number, transfer_date, status, notes, cancel_reason,
         source_location_id, destination_location_id, dispatched_at, received_at,
         source:inventory_locations!stock_transfers_source_location_id_fkey(name),
         destination:inventory_locations!stock_transfers_destination_location_id_fkey(name),
         requester:profiles!stock_transfers_requested_by_fkey(full_name),
         receiver:profiles!stock_transfers_received_by_fkey(full_name),
         stock_transfer_items(id, inventory_item_id, quantity_sent, quantity_received, unit_cost, notes,
           inventory_items(name, units(code)))`
      )
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("inventory_locations").select("id, name, type").eq("is_active", true).order("name"),
    supabase.from("inventory_items").select("id, name, sku, units(code)").eq("is_active", true).order("name"),
    supabase.from("inventory_balances").select("inventory_item_id, location_id, quantity_on_hand").gt("quantity_on_hand", 0),
  ])

  const loadError = transfersRes.error ?? locationsRes.error ?? itemsRes.error ?? balancesRes.error

  const transfers: TransferRow[] = ((transfersRes.data ?? []) as RawTransfer[]).map((t) => ({
    id: t.id,
    transfer_number: t.transfer_number,
    transfer_date: t.transfer_date,
    status: t.status,
    notes: t.notes,
    cancel_reason: t.cancel_reason,
    source_location_id: t.source_location_id,
    source_name: one(t.source)?.name ?? "-",
    destination_location_id: t.destination_location_id,
    destination_name: one(t.destination)?.name ?? "-",
    requested_by_name: one(t.requester)?.full_name ?? null,
    received_by_name: one(t.receiver)?.full_name ?? null,
    dispatched_at: t.dispatched_at,
    received_at: t.received_at,
    lines: (t.stock_transfer_items ?? [])
      .map((line) => ({
        id: line.id,
        inventory_item_id: line.inventory_item_id,
        item_name: one(line.inventory_items)?.name ?? "-",
        unit: one(one(line.inventory_items)?.units)?.code ?? "",
        quantity_sent: Number(line.quantity_sent),
        quantity_received: line.quantity_received === null ? null : Number(line.quantity_received),
        unit_cost: Number(line.unit_cost),
        notes: line.notes,
      }))
      .sort((a, b) => a.item_name.localeCompare(b.item_name, "id")),
  }))

  const items = ((itemsRes.data ?? []) as RawItem[]).map((item) => ({
    id: item.id,
    name: item.name,
    sku: item.sku,
    unit: one(item.units)?.code ?? "",
  }))

  const stock: StockMap = {}
  for (const b of balancesRes.data ?? []) {
    stock[`${b.location_id}:${b.inventory_item_id}`] = Number(b.quantity_on_hand)
  }

  return (
    <div>
      <PageHeader
        title="Transfer Stok"
        description="Pindahkan stok antara gudang pusat dan outlet. Transfer tidak dihitung sebagai pembelian, penjualan, atau biaya."
        breadcrumbs={[{ label: "Stok & Inventory", href: "/inventory" }, { label: "Transfer Stok" }]}
        actions={<StockTransferFormDialog locations={locationsRes.data ?? []} items={items} stock={stock} />}
      />
      {loadError ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat data transfer. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <TransfersTable transfers={transfers} />
      )}
    </div>
  )
}
