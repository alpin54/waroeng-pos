import "server-only"

import type { ExportTable } from "@/components/shared/export-actions"
import { ORDER_TYPE_LABELS, PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import type { BreakdownDimension, BreakdownRow, CashFlowReport, FinancialTotals, TimeseriesRow } from "./types"

const n = (v: unknown) => Number(v ?? 0)
const pctOf = (part: unknown, whole: unknown) => (n(whole) !== 0 ? Math.round((n(part) / n(whole)) * 1000) / 10 : null)

const methodLabel = (key: string) => PAYMENT_TYPE_LABELS[key as keyof typeof PAYMENT_TYPE_LABELS] ?? key

/** Profit & loss statement, following the formulas in the specification. */
export function profitAndLossTable(f: FinancialTotals): ExportTable {
  const net = n(f.net_sales)
  const line = (label: string, amount: unknown, opts: { emphasis?: boolean; indent?: number; sign?: -1 } = {}) => ({
    label,
    amount: opts.sign ? -n(amount) : n(amount),
    share: pctOf(opts.sign ? -n(amount) : n(amount), net),
    emphasis: opts.emphasis,
    indent: opts.indent,
  })
  return {
    title: "Laba Rugi",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "amount", label: "Jumlah", format: "currency" },
      { key: "share", label: "% Penjualan bersih", format: "percent" },
    ],
    rows: [
      line("Penjualan kotor", f.gross_sales),
      line("Diskon", f.discounts, { indent: 1, sign: -1 }),
      line(`Retur penjualan (${n(f.refund_count)} refund)`, f.sales_returns, { indent: 1, sign: -1 }),
      line("Penjualan bersih", f.net_sales, { emphasis: true }),
      line("HPP barang terjual", f.cogs_sold, { indent: 1, sign: -1 }),
      line("HPP retur yang dikembalikan ke stok", -n(f.cogs_returned), { indent: 1, sign: -1 }),
      line("Laba kotor", f.gross_profit, { emphasis: true }),
      line("Pengeluaran operasional", f.operating_expenses, { indent: 1, sign: -1 }),
      line("Kerugian persediaan: barang terbuang", f.loss_waste, { indent: 1, sign: -1 }),
      line("Kerugian persediaan: selisih stok opname / penyesuaian", f.loss_stock_adjustment, { indent: 1, sign: -1 }),
      line("Kerugian persediaan: susut pemotongan ayam", f.loss_chicken_processing, { indent: 1, sign: -1 }),
      line(`Kerugian persediaan: void tanpa pengembalian stok (${n(f.void_count)} void)`, f.loss_void_not_restocked, {
        indent: 1,
        sign: -1,
      }),
      line("Estimasi laba operasional", f.operating_profit, { emphasis: true }),
    ],
  }
}

export function pnlInfoTable(f: FinancialTotals): ExportTable {
  return {
    title: "Informasi",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "value", label: "Nilai", format: "number" },
    ],
    rows: [
      { label: "Jumlah transaksi (tanpa void)", value: n(f.transactions) },
      { label: "Rata-rata nilai transaksi (Rp)", value: n(f.average_transaction) },
      { label: "Margin laba kotor (%)", value: f.gross_margin_pct === null ? null : n(f.gross_margin_pct) },
      { label: "Pajak dipungut (Rp, di luar penjualan bersih)", value: n(f.tax) },
      { label: "Service charge (Rp, di luar penjualan bersih)", value: n(f.service_charge) },
    ],
  }
}

export function outletComparisonTable(rows: { name: string; f: FinancialTotals }[], centralExpenses: number): ExportTable {
  const table: ExportTable = {
    title: "Perbandingan Laba per Outlet",
    columns: [
      { key: "name", label: "Outlet" },
      { key: "net_sales", label: "Penjualan bersih", format: "currency" },
      { key: "cogs", label: "HPP", format: "currency" },
      { key: "gross_profit", label: "Laba kotor", format: "currency" },
      { key: "margin", label: "Margin", format: "percent" },
      { key: "expenses", label: "Pengeluaran", format: "currency" },
      { key: "losses", label: "Kerugian stok", format: "currency" },
      { key: "operating_profit", label: "Laba operasional", format: "currency" },
    ],
    rows: rows.map(({ name, f }) => ({
      name,
      net_sales: n(f.net_sales),
      cogs: n(f.cogs),
      gross_profit: n(f.gross_profit),
      margin: f.gross_margin_pct === null ? null : n(f.gross_margin_pct),
      expenses: n(f.operating_expenses),
      losses: n(f.inventory_losses),
      operating_profit: n(f.operating_profit),
    })),
  }
  if (centralExpenses) {
    table.rows.push({
      name: "Pusat (tidak dibagi ke outlet)",
      net_sales: null,
      cogs: null,
      gross_profit: null,
      margin: null,
      expenses: centralExpenses,
      losses: null,
      operating_profit: -centralExpenses,
    })
  }
  return table
}

export function expenseCategoryTable(rows: { category: string; total: unknown }[], total: unknown): ExportTable {
  return {
    title: "Pengeluaran per Kategori",
    columns: [
      { key: "category", label: "Kategori" },
      { key: "total", label: "Jumlah", format: "currency" },
      { key: "share", label: "Porsi", format: "percent" },
    ],
    rows: [
      ...rows.map((r) => ({ category: r.category, total: n(r.total), share: pctOf(r.total, total) })),
      ...(rows.length ? [{ category: "Total", total: n(total), share: 100, emphasis: true }] : []),
    ],
  }
}

export const DIMENSIONS: { key: BreakdownDimension; label: string; column: string }[] = [
  { key: "product", label: "Produk", column: "Produk" },
  { key: "category", label: "Kategori", column: "Kategori" },
  { key: "outlet", label: "Outlet", column: "Outlet" },
  { key: "cashier", label: "Kasir", column: "Kasir" },
  { key: "payment_method", label: "Metode Bayar", column: "Metode pembayaran" },
  { key: "order_type", label: "Tipe Pesanan", column: "Tipe pesanan" },
]

export function breakdownTable(dimension: BreakdownDimension, rows: BreakdownRow[]): ExportTable {
  const dim = DIMENSIONS.find((d) => d.key === dimension)!
  const money = dimension !== "payment_method"
  const label = (r: BreakdownRow) =>
    dimension === "payment_method"
      ? methodLabel(r.key)
      : dimension === "order_type"
        ? (ORDER_TYPE_LABELS[r.key as keyof typeof ORDER_TYPE_LABELS] ?? r.key)
        : r.label
  const totals = rows.reduce(
    (t, r) => ({
      transactions: t.transactions + n(r.transactions),
      quantity: t.quantity + n(r.quantity),
      gross: t.gross + n(r.gross_sales),
      discounts: t.discounts + n(r.discounts),
      returns: t.returns + n(r.returns),
      net: t.net + n(r.net_sales),
      cogs: t.cogs + n(r.cogs),
      profit: t.profit + n(r.gross_profit),
    }),
    { transactions: 0, quantity: 0, gross: 0, discounts: 0, returns: 0, net: 0, cogs: 0, profit: 0 }
  )
  const showQty = dimension === "product" || dimension === "category"

  return {
    title: `Penjualan per ${dim.label}`,
    columns: [
      { key: "label", label: dim.column },
      ...(showQty ? [{ key: "quantity", label: "Terjual", format: "number" as const }] : []),
      { key: "transactions", label: "Transaksi", format: "number" },
      { key: "gross", label: money ? "Penjualan kotor" : "Diterima", format: "currency" },
      ...(money ? [{ key: "discounts", label: "Diskon", format: "currency" as const }] : []),
      { key: "returns", label: "Retur", format: "currency" },
      { key: "net", label: money ? "Penjualan bersih" : "Bersih", format: "currency" },
      ...(money
        ? [
            { key: "cogs", label: "HPP", format: "currency" as const },
            { key: "profit", label: "Laba kotor", format: "currency" as const },
            { key: "share", label: "Porsi", format: "percent" as const },
          ]
        : [{ key: "share", label: "Porsi", format: "percent" as const }]),
    ],
    rows: [
      ...rows.map((r) => ({
        label: label(r),
        quantity: n(r.quantity),
        transactions: n(r.transactions),
        gross: n(r.gross_sales),
        discounts: n(r.discounts),
        returns: n(r.returns),
        net: n(r.net_sales),
        cogs: r.cogs === null ? null : n(r.cogs),
        profit: r.gross_profit === null ? null : n(r.gross_profit),
        share: pctOf(r.net_sales, totals.net),
      })),
      ...(rows.length > 1 && dimension !== "payment_method"
        ? [
            {
              label: "Total",
              quantity: totals.quantity,
              // Transactions can span several rows (e.g. products), so a sum would overcount.
              transactions: dimension === "product" || dimension === "category" ? null : totals.transactions,
              gross: totals.gross,
              discounts: totals.discounts,
              returns: totals.returns,
              net: totals.net,
              cogs: totals.cogs,
              profit: totals.profit,
              share: 100,
              emphasis: true,
            },
          ]
        : []),
    ],
  }
}

export const PERIODS = [
  { key: "day", label: "Harian" },
  { key: "week", label: "Mingguan" },
  { key: "month", label: "Bulanan" },
  { key: "year", label: "Tahunan" },
] as const
export type Period = (typeof PERIODS)[number]["key"]

export function periodSalesTable(rows: TimeseriesRow[], period: Period, labelOf: (bucket: string) => string): ExportTable {
  const title = { day: "Penjualan Harian", week: "Penjualan Mingguan", month: "Penjualan Bulanan", year: "Penjualan Tahunan" }[
    period
  ]
  return {
    title,
    columns: [
      { key: "label", label: period === "week" ? "Minggu mulai" : "Periode" },
      { key: "transactions", label: "Transaksi", format: "number" },
      { key: "gross", label: "Penjualan kotor", format: "currency" },
      { key: "net", label: "Penjualan bersih", format: "currency" },
      { key: "cogs", label: "HPP", format: "currency" },
      { key: "profit", label: "Laba kotor", format: "currency" },
      { key: "expenses", label: "Pengeluaran", format: "currency" },
      { key: "operating", label: "Laba operasional", format: "currency" },
    ],
    rows: rows.map((r) => ({
      label: labelOf(r.bucket),
      transactions: n(r.transactions),
      gross: n(r.gross_sales),
      net: n(r.net_sales),
      cogs: n(r.cogs),
      profit: n(r.gross_profit),
      expenses: n(r.expenses),
      operating: n(r.operating_profit),
    })),
  }
}

const SOURCE_LABEL: Record<CashFlowReport["rows"][number]["source"], string> = {
  sales: "Penjualan",
  refunds: "Refund & void",
  purchases: "Pembayaran pembelian",
  expenses: "Pengeluaran operasional",
}

export function cashFlowTable(r: CashFlowReport): ExportTable {
  const inflow = r.rows.filter((x) => x.direction === "in")
  const outflow = r.rows.filter((x) => x.direction === "out")
  const row = (x: CashFlowReport["rows"][number]) => ({
    label: `${SOURCE_LABEL[x.source]} · ${methodLabel(x.method)}`,
    amount: x.direction === "in" ? n(x.amount) : -n(x.amount),
    indent: 1,
  })
  return {
    title: "Arus Kas",
    columns: [
      { key: "label", label: "Keterangan" },
      { key: "amount", label: "Jumlah", format: "currency" },
    ],
    rows: [
      ...inflow.map(row),
      { label: "Total kas masuk", amount: n(r.cash_in), emphasis: true },
      ...outflow.map(row),
      { label: "Total kas keluar", amount: -n(r.cash_out), emphasis: true },
      { label: "Arus kas bersih", amount: n(r.net_cash_flow), emphasis: true },
    ],
  }
}

export function cashByMethodTable(r: CashFlowReport): ExportTable {
  const methods = [...new Set(r.rows.map((x) => x.method))]
  const sum = (method: string, direction: "in" | "out") =>
    r.rows.filter((x) => x.method === method && x.direction === direction).reduce((s, x) => s + n(x.amount), 0)
  return {
    title: "Arus Kas per Metode",
    columns: [
      { key: "label", label: "Metode" },
      { key: "in", label: "Masuk", format: "currency" },
      { key: "out", label: "Keluar", format: "currency" },
      { key: "net", label: "Bersih", format: "currency" },
    ],
    rows: methods.map((m) => ({ label: methodLabel(m), in: sum(m, "in"), out: sum(m, "out"), net: sum(m, "in") - sum(m, "out") })),
  }
}

export type ChickenUsageRow = {
  item_id: string
  name: string
  type: "whole_chicken" | "chicken_part"
  purchased: unknown
  processed: unknown
  produced: unknown
  sold: unknown
  wasted: unknown
  waste_cost: unknown
  on_hand: unknown
}

export function chickenUsageTable(rows: ChickenUsageRow[]): ExportTable {
  return {
    title: "Pemakaian Ayam",
    columns: [
      { key: "name", label: "Item" },
      { key: "purchased", label: "Dibeli", format: "number" },
      { key: "processed", label: "Dipotong", format: "number" },
      { key: "produced", label: "Hasil potong", format: "number" },
      { key: "sold", label: "Terjual", format: "number" },
      { key: "wasted", label: "Terbuang", format: "number" },
      { key: "waste_cost", label: "Nilai terbuang", format: "currency" },
      { key: "on_hand", label: "Stok saat ini", format: "number" },
    ],
    rows: rows.map((r) => ({
      name: r.type === "whole_chicken" ? `${r.name} (utuh)` : r.name,
      purchased: n(r.purchased),
      processed: n(r.processed),
      produced: n(r.produced),
      sold: n(r.sold),
      wasted: n(r.wasted),
      waste_cost: n(r.waste_cost),
      on_hand: n(r.on_hand),
    })),
  }
}
