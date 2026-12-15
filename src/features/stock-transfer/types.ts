export type TransferStatus = "draft" | "in_transit" | "received" | "cancelled"

export type LocationOption = { id: string; name: string; type: string }

export type TransferableItem = {
  id: string
  name: string
  sku: string
  unit: string
}

/** quantity on hand keyed by `${location_id}:${inventory_item_id}` */
export type StockMap = Record<string, number>

export type TransferLine = {
  id: string
  inventory_item_id: string
  item_name: string
  unit: string
  quantity_sent: number
  quantity_received: number | null
  unit_cost: number
  notes: string | null
}

export type TransferRow = {
  id: string
  transfer_number: string
  transfer_date: string
  status: TransferStatus
  notes: string | null
  cancel_reason: string | null
  source_location_id: string
  source_name: string
  destination_location_id: string
  destination_name: string
  requested_by_name: string | null
  dispatched_at: string | null
  received_at: string | null
  received_by_name: string | null
  lines: TransferLine[]
}

export const TRANSFER_STATUS: Record<TransferStatus, { label: string; tone: "neutral" | "info" | "success" | "danger" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_transit: { label: "Dalam Pengiriman", tone: "info" },
  received: { label: "Diterima", tone: "success" },
  cancelled: { label: "Dibatalkan", tone: "danger" },
}
