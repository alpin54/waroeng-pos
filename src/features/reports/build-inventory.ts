import "server-only"

import type { ExportTable } from "@/components/shared/export-actions"
import { PAYMENT_STATUS, type PaymentStatus } from "@/features/purchases/constants"
import { TRANSFER_STATUS, type TransferStatus } from "@/features/stock-transfer/types"
import { INVENTORY_ITEM_TYPE_LABELS } from "@/lib/validations/inventory-item"
import { formatDate, formatDateTime } from "@/lib/utils/format"

// Shapes returned by the RPCs in migration 0028. Numbers may arrive as strings.
type Num = number | string

export type PurchaseReport = {
  totals: {
    count: number
    total_cost: Num
    paid: Num
    outstanding: Num
    chicken_count: number
    chicken_cost: Num
    chicken_kg: Num
    chicken_birds: Num
    avg_price_per_kg: Num | null
    avg_cost_per_bird: Num | null
    avg_weight_per_bird: Num | null
    other_count: number
    other_cost: Num
  }
  by_supplier: { supplier: string; count: number; total_cost: Num; paid: Num; outstanding: Num; chicken_kg: Num; chicken_birds: Num }[]
  by_location: { location: string; count: number; total_cost: Num; chicken_cost: Num; other_cost: Num }[]
  by_payment_status: { status: PaymentStatus; count: number; total_cost: Num; outstanding: Num }[]
  chicken_purchases: {
    invoice: string
    date: string
    supplier: string
    location: string
    kg: Num
    birds: Num
    total_cost: Num
    price_per_kg: Num | null
    cost_per_bird: Num | null
    payment_status: PaymentStatus
  }[]
}

export type ChickenProcessingReport = {
  totals: {
    batches: number
    chickens_processed: Num
    batch_cost: Num
    allocated_cost: Num
    abnormal_waste_cost: Num
    expected_pieces: Num
    actual_pieces: Num
  }
  by_part: { item: string; expected: Num; actual: Num; variance: Num; variance_pct: Num | null; allocated_cost: Num; avg_unit_cost: Num | null }[]
  batches: {
    processed_at: string
    invoice: string | null
    location: string
    chickens: Num
    expected: Num
    actual: Num
    cost: Num
    abnormal_waste_cost: Num
  }[]
}

export type ValuationRow = {
  item: string
  sku: string | null
  type: keyof typeof INVENTORY_ITEM_TYPE_LABELS
  unit: string
  location: string
  quantity: Num
  average_cost: Num
  value: Num
  min_stock: Num
  low: boolean
}

export type MovementRow = {
  item: string
  type: keyof typeof INVENTORY_ITEM_TYPE_LABELS
  unit: string
  location: string
  opening: Num
  purchased: Num
  produced: Num
  processed: Num
  sold: Num
  transfer_in: Num
  transfer_out: Num
  adjusted: Num
  wasted: Num
  closing: Num
  sold_cost: Num
}

export type TransferRow = {
  number: string
  date: string
  status: TransferStatus
  from: string
  to: string
  lines: number
  quantity_sent: Num
  quantity_received: Num | null
  value_sent: Num
  shortfall_value: Num
}

export type OpnameRow = {
  number: string
  date: string
  status: "draft" | "submitted" | "approved" | "rejected"
  location: string
  lines: number
  lines_with_difference: number
  gain_value: Num
  loss_value: Num
  net_value: Num
}

export type WasteRow = {
  reason: keyof typeof WASTE_REASON_LABELS
  item: string
  unit: string
  location: string
  entries: number
  quantity: Num
  cost: Num
}

export const WASTE_REASON_LABELS = {
  ayam_rusak: "Ayam rusak",
  ayam_basi: "Ayam basi",
  ayam_tidak_terjual: "Ayam tidak terjual",
  bahan_baku_rusak: "Bahan baku rusak",
  kesalahan_produksi: "Kesalahan produksi",
  lainnya: "Lainnya",
} as const

const OPNAME_STATUS_LABELS: Record<OpnameRow["status"], string> = {
  draft: "Draft",
  submitted: "Menunggu persetujuan",
  approved: "Disetujui",
  rejected: "Ditolak",
}

const n = (v: unknown) => Number(v ?? 0)
const maybe = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const sum = <T>(rows: T[], pick: (r: T) => unknown) => rows.reduce((s, r) => s + n(pick(r)), 0)
const round2 = (v: number) => Math.round(v * 100) / 100

// ---------------------------------------------------------------- purchases

export function purchaseSummaryTable(r: PurchaseReport): ExportTable {
  const t = r.totals
  return {
    title: "Ringkasan Pembelian",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "count", label: "Faktur", format: "number" },
      { key: "amount", label: "Nilai", format: "currency" },
    ],
    rows: [
      { label: "Pembelian ayam", count: t.chicken_count, amount: n(t.chicken_cost), indent: 1 },
      { label: "Pembelian lainnya", count: t.other_count, amount: n(t.other_cost), indent: 1 },
      { label: "Total pembelian", count: t.count, amount: n(t.total_cost), emphasis: true },
      { label: "Sudah dibayar", count: null, amount: n(t.paid), indent: 1 },
      { label: "Belum dibayar (hutang)", count: null, amount: n(t.outstanding), indent: 1 },
    ],
  }
}

export function chickenPurchaseStatsTable(r: PurchaseReport): ExportTable {
  const t = r.totals
  return {
    title: "Statistik Pembelian Ayam",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "value", label: "Nilai", format: "number" },
    ],
    rows: [
      { label: "Total berat (kg)", value: n(t.chicken_kg) },
      { label: "Total ayam (ekor)", value: n(t.chicken_birds) },
      { label: "Rata-rata berat per ekor (kg)", value: maybe(t.avg_weight_per_bird) },
      { label: "Rata-rata harga per kg (Rp)", value: maybe(t.avg_price_per_kg) },
      { label: "Rata-rata biaya per ekor (Rp)", value: maybe(t.avg_cost_per_bird) },
    ],
  }
}

export function purchaseBySupplierTable(r: PurchaseReport): ExportTable {
  const rows = r.by_supplier
  return {
    title: "Pembelian per Supplier",
    columns: [
      { key: "supplier", label: "Supplier" },
      { key: "count", label: "Faktur", format: "number" },
      { key: "kg", label: "Ayam (kg)", format: "number" },
      { key: "birds", label: "Ayam (ekor)", format: "number" },
      { key: "total", label: "Total", format: "currency" },
      { key: "paid", label: "Dibayar", format: "currency" },
      { key: "outstanding", label: "Sisa hutang", format: "currency" },
    ],
    rows: [
      ...rows.map((x) => ({
        supplier: x.supplier,
        count: x.count,
        kg: n(x.chicken_kg),
        birds: n(x.chicken_birds),
        total: n(x.total_cost),
        paid: n(x.paid),
        outstanding: n(x.outstanding),
      })),
      ...(rows.length > 1
        ? [
            {
              supplier: "Total",
              count: sum(rows, (x) => x.count),
              kg: round2(sum(rows, (x) => x.chicken_kg)),
              birds: sum(rows, (x) => x.chicken_birds),
              total: sum(rows, (x) => x.total_cost),
              paid: sum(rows, (x) => x.paid),
              outstanding: sum(rows, (x) => x.outstanding),
              emphasis: true,
            },
          ]
        : []),
    ],
  }
}

export function purchaseByLocationTable(r: PurchaseReport): ExportTable {
  return {
    title: "Pembelian per Lokasi Penerimaan",
    columns: [
      { key: "location", label: "Lokasi" },
      { key: "count", label: "Faktur", format: "number" },
      { key: "chicken", label: "Ayam", format: "currency" },
      { key: "other", label: "Lainnya", format: "currency" },
      { key: "total", label: "Total", format: "currency" },
    ],
    rows: r.by_location.map((x) => ({
      location: x.location,
      count: x.count,
      chicken: n(x.chicken_cost),
      other: n(x.other_cost),
      total: n(x.total_cost),
    })),
  }
}

export function purchaseByStatusTable(r: PurchaseReport): ExportTable {
  return {
    title: "Status Pembayaran Pembelian",
    columns: [
      { key: "status", label: "Status" },
      { key: "count", label: "Faktur", format: "number" },
      { key: "total", label: "Total", format: "currency" },
      { key: "outstanding", label: "Sisa hutang", format: "currency" },
    ],
    rows: r.by_payment_status.map((x) => ({
      status: PAYMENT_STATUS[x.status]?.label ?? x.status,
      count: x.count,
      total: n(x.total_cost),
      outstanding: n(x.outstanding),
    })),
  }
}

export function chickenPurchaseListTable(r: PurchaseReport): ExportTable {
  return {
    title: "Daftar Pembelian Ayam",
    columns: [
      { key: "date", label: "Tanggal" },
      { key: "invoice", label: "No. faktur" },
      { key: "supplier", label: "Supplier" },
      { key: "location", label: "Lokasi" },
      { key: "kg", label: "Berat (kg)", format: "number" },
      { key: "birds", label: "Ekor", format: "number" },
      { key: "per_kg", label: "Rp/kg", format: "currency" },
      { key: "per_bird", label: "Rp/ekor", format: "currency" },
      { key: "total", label: "Total", format: "currency" },
      { key: "status", label: "Pembayaran" },
    ],
    rows: r.chicken_purchases.map((x) => ({
      date: formatDate(x.date),
      invoice: x.invoice,
      supplier: x.supplier,
      location: x.location,
      kg: n(x.kg),
      birds: n(x.birds),
      per_kg: maybe(x.price_per_kg),
      per_bird: maybe(x.cost_per_bird),
      total: n(x.total_cost),
      status: PAYMENT_STATUS[x.payment_status]?.label ?? x.payment_status,
    })),
  }
}

// ---------------------------------------------------------- chicken processing

export function processingSummaryTable(r: ChickenProcessingReport): ExportTable {
  const t = r.totals
  const variance = n(t.actual_pieces) - n(t.expected_pieces)
  return {
    title: "Ringkasan Pemotongan Ayam",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "value", label: "Nilai", format: "number" },
    ],
    rows: [
      { label: "Batch pemotongan", value: t.batches },
      { label: "Ayam dipotong (ekor)", value: n(t.chickens_processed) },
      { label: "Hasil potong standar (pcs)", value: n(t.expected_pieces) },
      { label: "Hasil potong aktual (pcs)", value: n(t.actual_pieces) },
      { label: "Selisih hasil potong (pcs)", value: variance },
      { label: "Biaya ayam dipotong (Rp)", value: n(t.batch_cost), emphasis: true },
      { label: "Dialokasikan ke potongan (Rp)", value: n(t.allocated_cost), indent: 1 },
      { label: "Susut / waste tidak normal (Rp)", value: n(t.abnormal_waste_cost), indent: 1 },
    ],
  }
}

export function processingByPartTable(r: ChickenProcessingReport): ExportTable {
  return {
    title: "Hasil Potong per Bagian",
    columns: [
      { key: "item", label: "Bagian" },
      { key: "expected", label: "Standar", format: "number" },
      { key: "actual", label: "Aktual", format: "number" },
      { key: "variance", label: "Selisih", format: "number" },
      { key: "variance_pct", label: "Selisih %", format: "percent" },
      { key: "allocated", label: "Biaya dialokasikan", format: "currency" },
      { key: "unit_cost", label: "Biaya rata-rata/pcs", format: "currency" },
    ],
    rows: r.by_part.map((x) => ({
      item: x.item,
      expected: n(x.expected),
      actual: n(x.actual),
      variance: n(x.variance),
      variance_pct: maybe(x.variance_pct),
      allocated: n(x.allocated_cost),
      unit_cost: maybe(x.avg_unit_cost),
    })),
  }
}

export function processingBatchesTable(r: ChickenProcessingReport): ExportTable {
  return {
    title: "Batch Pemotongan",
    columns: [
      { key: "at", label: "Waktu" },
      { key: "invoice", label: "Faktur pembelian" },
      { key: "location", label: "Lokasi" },
      { key: "chickens", label: "Ekor", format: "number" },
      { key: "expected", label: "Standar (pcs)", format: "number" },
      { key: "actual", label: "Aktual (pcs)", format: "number" },
      { key: "cost", label: "Biaya", format: "currency" },
      { key: "waste", label: "Susut", format: "currency" },
    ],
    rows: r.batches.map((x) => ({
      at: formatDateTime(x.processed_at),
      invoice: x.invoice ?? "-",
      location: x.location,
      chickens: n(x.chickens),
      expected: n(x.expected),
      actual: n(x.actual),
      cost: n(x.cost),
      waste: n(x.abnormal_waste_cost),
    })),
  }
}

// ----------------------------------------------------------------- inventory

export function valuationTable(rows: ValuationRow[], title = "Nilai Persediaan"): ExportTable {
  const total = sum(rows, (x) => x.value)
  return {
    title,
    columns: [
      { key: "item", label: "Item" },
      { key: "type", label: "Jenis" },
      { key: "location", label: "Lokasi" },
      { key: "quantity", label: "Stok", format: "number" },
      { key: "unit", label: "Satuan" },
      { key: "min", label: "Minimum", format: "number" },
      { key: "avg", label: "HPP rata-rata", format: "currency" },
      { key: "value", label: "Nilai", format: "currency" },
      { key: "status", label: "Status" },
    ],
    rows: [
      ...rows.map((x) => ({
        item: x.item,
        type: INVENTORY_ITEM_TYPE_LABELS[x.type] ?? x.type,
        location: x.location,
        quantity: n(x.quantity),
        unit: x.unit,
        min: n(x.min_stock) || null,
        avg: n(x.average_cost),
        value: n(x.value),
        status: n(x.quantity) <= 0 ? "Habis" : x.low ? "Menipis" : "Aman",
      })),
      ...(rows.length > 1
        ? [{ item: "Total", type: null, location: null, quantity: null, unit: null, min: null, avg: null, value: round2(total), status: null, emphasis: true }]
        : []),
    ],
  }
}

export function valuationByTypeTable(rows: ValuationRow[]): ExportTable {
  const groups = new Map<string, number>()
  for (const r of rows) groups.set(r.type, (groups.get(r.type) ?? 0) + n(r.value))
  const total = [...groups.values()].reduce((s, v) => s + v, 0)
  return {
    title: "Nilai Persediaan per Jenis",
    columns: [
      { key: "type", label: "Jenis" },
      { key: "value", label: "Nilai", format: "currency" },
      { key: "share", label: "Porsi", format: "percent" },
    ],
    rows: [...groups.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([type, value]) => ({
        type: INVENTORY_ITEM_TYPE_LABELS[type as ValuationRow["type"]] ?? type,
        value: round2(value),
        share: total ? Math.round((value / total) * 1000) / 10 : null,
      })),
  }
}

export function movementTable(rows: MovementRow[]): ExportTable {
  return {
    title: "Mutasi Persediaan",
    columns: [
      { key: "item", label: "Item" },
      { key: "location", label: "Lokasi" },
      { key: "unit", label: "Satuan" },
      { key: "opening", label: "Awal", format: "number" },
      { key: "purchased", label: "Beli", format: "number" },
      { key: "produced", label: "Hasil potong", format: "number" },
      { key: "processed", label: "Dipotong", format: "number" },
      { key: "transfer_in", label: "Transfer masuk", format: "number" },
      { key: "transfer_out", label: "Transfer keluar", format: "number" },
      { key: "sold", label: "Terpakai jual", format: "number" },
      { key: "adjusted", label: "Penyesuaian", format: "number" },
      { key: "wasted", label: "Terbuang", format: "number" },
      { key: "closing", label: "Akhir", format: "number" },
      { key: "sold_cost", label: "HPP terpakai", format: "currency" },
    ],
    rows: rows.map((x) => ({
      item: x.item,
      location: x.location,
      unit: x.unit,
      opening: n(x.opening),
      purchased: n(x.purchased),
      produced: n(x.produced),
      processed: n(x.processed),
      transfer_in: n(x.transfer_in),
      transfer_out: n(x.transfer_out),
      sold: n(x.sold),
      adjusted: n(x.adjusted),
      wasted: n(x.wasted),
      closing: n(x.closing),
      sold_cost: n(x.sold_cost),
    })),
  }
}

/** Stock usage per location: what was consumed by sales and waste. */
export function usageByLocationTable(rows: MovementRow[]): ExportTable {
  const groups = new Map<string, { cost: number; lines: number }>()
  for (const r of rows) {
    const g = groups.get(r.location) ?? { cost: 0, lines: 0 }
    g.cost += n(r.sold_cost)
    if (n(r.sold) !== 0) g.lines += 1
    groups.set(r.location, g)
  }
  return {
    title: "Pemakaian Stok per Lokasi",
    columns: [
      { key: "location", label: "Lokasi" },
      { key: "lines", label: "Item terpakai", format: "number" },
      { key: "cost", label: "HPP terpakai", format: "currency" },
    ],
    rows: [...groups.entries()].map(([location, g]) => ({ location, lines: g.lines, cost: round2(g.cost) })),
  }
}

export function transferTable(rows: TransferRow[]): ExportTable {
  return {
    title: "Transfer Stok",
    columns: [
      { key: "date", label: "Tanggal" },
      { key: "number", label: "Nomor" },
      { key: "from", label: "Dari" },
      { key: "to", label: "Ke" },
      { key: "status", label: "Status" },
      { key: "lines", label: "Item", format: "number" },
      { key: "sent", label: "Qty dikirim", format: "number" },
      { key: "received", label: "Qty diterima", format: "number" },
      { key: "value", label: "Nilai dikirim", format: "currency" },
      { key: "shortfall", label: "Selisih kurang", format: "currency" },
    ],
    rows: rows.map((x) => ({
      date: formatDate(x.date),
      number: x.number,
      from: x.from,
      to: x.to,
      status: TRANSFER_STATUS[x.status]?.label ?? x.status,
      lines: x.lines,
      sent: n(x.quantity_sent),
      received: maybe(x.quantity_received),
      value: n(x.value_sent),
      shortfall: n(x.shortfall_value),
    })),
  }
}

export function opnameTable(rows: OpnameRow[]): ExportTable {
  return {
    title: "Stok Opname",
    columns: [
      { key: "date", label: "Tanggal" },
      { key: "number", label: "Nomor" },
      { key: "location", label: "Lokasi" },
      { key: "status", label: "Status" },
      { key: "lines", label: "Item", format: "number" },
      { key: "diff", label: "Item selisih", format: "number" },
      { key: "gain", label: "Selisih lebih", format: "currency" },
      { key: "loss", label: "Selisih kurang", format: "currency" },
      { key: "net", label: "Bersih", format: "currency" },
    ],
    rows: rows.map((x) => ({
      date: formatDate(x.date),
      number: x.number,
      location: x.location,
      status: OPNAME_STATUS_LABELS[x.status] ?? x.status,
      lines: x.lines,
      diff: x.lines_with_difference,
      gain: n(x.gain_value),
      loss: -n(x.loss_value),
      net: n(x.net_value),
    })),
  }
}

export function wasteTable(rows: WasteRow[]): ExportTable {
  const total = sum(rows, (x) => x.cost)
  return {
    title: "Barang Terbuang",
    columns: [
      { key: "reason", label: "Alasan" },
      { key: "item", label: "Item" },
      { key: "location", label: "Lokasi" },
      { key: "entries", label: "Catatan", format: "number" },
      { key: "quantity", label: "Jumlah", format: "number" },
      { key: "unit", label: "Satuan" },
      { key: "cost", label: "Nilai", format: "currency" },
    ],
    rows: [
      ...rows.map((x) => ({
        reason: WASTE_REASON_LABELS[x.reason] ?? x.reason,
        item: x.item,
        location: x.location,
        entries: x.entries,
        quantity: n(x.quantity),
        unit: x.unit,
        cost: n(x.cost),
      })),
      ...(rows.length > 1
        ? [{ reason: "Total", item: null, location: null, entries: sum(rows, (x) => x.entries), quantity: null, unit: null, cost: round2(total), emphasis: true }]
        : []),
    ],
  }
}
