import type { StatusTone } from "@/components/shared/status-badge"

export const WASTE_REASONS = [
  "ayam_rusak",
  "ayam_basi",
  "ayam_tidak_terjual",
  "bahan_baku_rusak",
  "kesalahan_produksi",
  "lainnya",
] as const
export type WasteReason = (typeof WASTE_REASONS)[number]

export const WASTE_REASON_LABELS: Record<WasteReason, string> = {
  ayam_rusak: "Ayam rusak",
  ayam_basi: "Ayam basi",
  ayam_tidak_terjual: "Ayam tidak terjual",
  bahan_baku_rusak: "Bahan baku rusak",
  kesalahan_produksi: "Kesalahan produksi",
  lainnya: "Lainnya",
}

export type OpnameStatus = "draft" | "submitted" | "approved" | "rejected"

export const OPNAME_STATUS: Record<OpnameStatus, { label: string; tone: StatusTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  submitted: { label: "Menunggu persetujuan", tone: "warning" },
  approved: { label: "Disetujui", tone: "success" },
  rejected: { label: "Ditolak", tone: "danger" },
}

export const MOVEMENT_TYPES = [
  "purchase",
  "chicken_processing_input",
  "chicken_processing_output",
  "sales_deduction",
  "sales_return",
  "transfer_out",
  "transfer_in",
  "stock_adjustment",
  "stock_opname",
  "waste",
  "opening_balance",
] as const
export type MovementType = (typeof MOVEMENT_TYPES)[number]

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  purchase: "Pembelian",
  chicken_processing_input: "Ayam dipotong",
  chicken_processing_output: "Hasil potong",
  sales_deduction: "Penjualan",
  sales_return: "Retur penjualan",
  transfer_out: "Transfer keluar",
  transfer_in: "Transfer masuk",
  stock_adjustment: "Penyesuaian",
  stock_opname: "Stok opname",
  waste: "Terbuang",
  opening_balance: "Saldo awal",
}

export type ManagedLocation = { id: string; name: string; type: string }

/** One stock line: an item at a location (no row means zero stock). */
export type StockLine = {
  item_id: string
  item_name: string
  sku: string
  type: string
  unit: string
  location_id: string
  location_name: string
  quantity: number
  average_cost: number
  value: number
  min_stock: number
}

export type CountableItem = { id: string; name: string; sku: string; unit: string; type: string }

export function stockTone(quantity: number, min: number): { label: string; tone: StatusTone } {
  if (quantity <= 0) return { label: "Habis", tone: "danger" }
  if (min > 0 && quantity <= min) return { label: "Menipis", tone: "warning" }
  return { label: "Aman", tone: "success" }
}
