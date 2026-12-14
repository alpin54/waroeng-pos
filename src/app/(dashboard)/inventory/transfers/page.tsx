import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
import { StockTransferCreateButton } from "@/features/stock-transfer/stock-transfer-create-button"
import { formatDate } from "@/lib/utils/format"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"

const STATUS_LABELS: Record<string, { label: string; variant: any }> = {
  draft: { label: "Draft", variant: "secondary" },
  in_transit: { label: "Dalam Pengiriman", variant: "default" },
  received: { label: "Diterima", variant: "default" },
  cancelled: { label: "Dibatalkan", variant: "destructive" },
}

export default async function StockTransfersPage() {
  await getSessionUser()
  const supabase = await createClient()

  const [
    { data: locations },
    { data: inventoryItems },
    { data: transfers },
  ] = await Promise.all([
    supabase.from("inventory_locations").select("id, name").eq("active", true),
    supabase.from("inventory_items").select("id, name").eq("active", true).order("name"),
    supabase
      .from("stock_transfers")
      .select(
        `
        id,
        transfer_number,
        transfer_date,
        status,
        source_location_id,
        destination_location_id,
        created_by,
        source_location:inventory_locations!source_location_id(name),
        destination_location:inventory_locations!destination_location_id(name),
        stock_transfer_items (
          id,
          quantity,
          inventory_item:inventory_items(name)
        )
      `
      )
      .order("transfer_date", { ascending: false }),
  ])

  const normalizedTransfers = (transfers ?? []).map((t: any) => {
    const sourceLocation = Array.isArray(t.source_location)
      ? t.source_location[0]
      : t.source_location
    const destLocation = Array.isArray(t.destination_location)
      ? t.destination_location[0]
      : t.destination_location
    const items = Array.isArray(t.stock_transfer_items)
      ? t.stock_transfer_items
      : [t.stock_transfer_items]
    return { ...t, source_location: sourceLocation, destination_location: destLocation, items }
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transfer Stok"
        description="Kelola transfer stok antar lokasi"
        breadcrumbs={[
          { label: "Inventory", href: "/inventory" },
          { label: "Transfer Stok" },
        ]}
        actions={
          <StockTransferCreateButton
            locations={locations || []}
            inventoryItems={inventoryItems || []}
          />
        }
      />

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>No. Transfer</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Dari</TableHead>
              <TableHead>Ke</TableHead>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {normalizedTransfers.length > 0 ? (
              normalizedTransfers.map((t: any) => (
                <TableRow key={t.id}>
                  <TableCell className="font-mono text-sm">{t.transfer_number}</TableCell>
                  <TableCell>{formatDate(t.transfer_date)}</TableCell>
                  <TableCell>{t.source_location?.name}</TableCell>
                  <TableCell>{t.destination_location?.name}</TableCell>
                  <TableCell>
                    <div className="text-sm space-y-1">
                      {t.items.map((item: any) => (
                        <div key={item.id}>{item.inventory_item?.name}</div>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="text-sm space-y-1">
                      {t.items.map((item: any) => (
                        <div key={item.id}>{item.quantity}</div>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_LABELS[t.status]?.variant || "default"}>
                      {STATUS_LABELS[t.status]?.label || t.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  Belum ada transfer stok
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
