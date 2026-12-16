import Link from "next/link"

import { PageHeader } from "@/components/shared/page-header"
import { Card, CardContent } from "@/components/ui/card"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { canApproveRefund } from "@/types/auth"
import { one } from "@/lib/utils"
import { dayRangeToInstants, parseDayRange } from "@/lib/utils/date-range"
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { SALE_STATUS_VALUES, type SaleStatus } from "@/features/sales/constants"
import { SalesHistoryFilters } from "@/features/sales/sales-history-filters"
import { SalesHistoryTable, type SaleRow } from "@/features/sales/sales-history-table"

const PAGE_SIZE = 25
const NO_OUTLET = "00000000-0000-0000-0000-000000000000"

type SearchParams = {
  from?: string
  to?: string
  outlet?: string
  status?: string
  method?: string
  q?: string
  page?: string
}

type RawSale = {
  id: string
  invoice_number: string
  sold_at: string
  cashier_id: string
  order_type: SaleRow["orderType"]
  table_number: string | null
  grand_total: number | string
  status: SaleStatus
  outlets: { name: string } | { name: string }[] | null
  sale_items: { quantity: number | string }[]
  sale_payments: { payment_method: SaleRow["paymentMethods"][number] }[]
}

type Summary = {
  transactions: number
  voided: number
  gross_sales: number | string
  discounts: number | string
  refunds: number | string
  refund_count: number
  net_sales: number | string
  by_payment_method: Record<string, number | string>
  pending_refunds?: number
}

export default async function SalesHistoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const params = await searchParams
  const supabase = await createClient()

  // Outlets the user may filter by (RLS enforces the same on every query).
  let outletQuery = supabase
    .from("outlets")
    .select("id, name")
    .eq("is_active", true)
    .eq("is_central_warehouse", false)
    .order("code")
  if (session.profile.role !== "owner") {
    outletQuery = outletQuery.in("id", session.outletIds.length ? session.outletIds : [NO_OUTLET])
  }
  const { data: outletRows } = await outletQuery
  const outlets = outletRows ?? []

  const range = parseDayRange(params.from, params.to)
  const { start, end } = dayRangeToInstants(range)
  const outlet = outlets.some((o) => o.id === params.outlet) ? params.outlet! : null
  const status = SALE_STATUS_VALUES.includes(params.status as SaleStatus) ? (params.status as SaleStatus) : null
  const method = params.method && params.method in PAYMENT_TYPE_LABELS ? params.method : null
  const query = (params.q ?? "").trim().slice(0, 40)
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1)

  let salesQuery = supabase
    .from("sales")
    .select(
      `id, invoice_number, sold_at, cashier_id, order_type, table_number, grand_total, status,
       outlets(name), sale_items(quantity), sale_payments${method ? "!inner" : ""}(payment_method)`,
      { count: "exact" }
    )
    .gte("sold_at", start)
    .lt("sold_at", end)
    .order("sold_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

  if (outlet) salesQuery = salesQuery.eq("outlet_id", outlet)
  if (status) salesQuery = salesQuery.eq("status", status)
  if (method) salesQuery = salesQuery.eq("sale_payments.payment_method", method)
  if (query) salesQuery = salesQuery.ilike("invoice_number", `%${query.replace(/[%_,()\\]/g, "")}%`)

  const [salesRes, summaryRes] = await Promise.all([
    salesQuery,
    supabase.rpc("sales_history_summary", { p_from: start, p_to: end, p_outlet_id: outlet }),
  ])

  const raw = (salesRes.data ?? []) as RawSale[]
  const cashierIds = [...new Set(raw.map((s) => s.cashier_id))]
  const { data: names } = cashierIds.length
    ? await supabase.from("v_staff_names").select("id, full_name").in("id", cashierIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((names ?? []).map((n) => [n.id, n.full_name]))

  const rows: SaleRow[] = raw.map((s) => ({
    id: s.id,
    invoiceNumber: s.invoice_number,
    soldAt: s.sold_at,
    outletName: one(s.outlets)?.name ?? "-",
    cashierName: nameById.get(s.cashier_id) ?? "-",
    orderType: s.order_type,
    tableNumber: s.table_number,
    itemCount: s.sale_items.reduce((n, i) => n + Number(i.quantity), 0),
    grandTotal: Number(s.grand_total),
    status: s.status,
    paymentMethods: [...new Set(s.sale_payments.map((p) => p.payment_method))],
  }))

  const total = salesRes.count ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const summary = summaryRes.data as Summary | null
  const periodLabel = range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} – ${formatDate(range.to)}`

  return (
    <div className="space-y-4">
      <PageHeader
        title="Riwayat Penjualan"
        description={
          session.profile.role === "cashier"
            ? "Transaksi di outlet Anda. Klik transaksi untuk melihat detail atau mencetak ulang struk."
            : "Semua transaksi penjualan. Klik transaksi untuk melihat detail atau mencetak ulang struk."
        }
        breadcrumbs={[{ label: "Utama" }, { label: "Riwayat Penjualan" }]}
      />

      <SalesHistoryFilters
        range={range}
        outlets={outlets}
        outlet={outlet}
        status={status}
        method={method}
        query={query}
      />

      {summary ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard
              label="Transaksi"
              value={formatNumber(summary.transactions)}
              note={summary.voided ? `${summary.voided} void` : undefined}
            />
            <SummaryCard
              label="Penjualan Kotor"
              value={formatCurrency(summary.gross_sales)}
              note={Number(summary.discounts) ? `Diskon ${formatCurrency(summary.discounts)}` : undefined}
            />
            <SummaryCard
              label="Refund"
              value={formatCurrency(summary.refunds)}
              note={summary.refund_count ? `${summary.refund_count} refund` : undefined}
            />
            <SummaryCard
              label="Penjualan Bersih"
              value={formatCurrency(summary.net_sales)}
              note={
                summary.transactions
                  ? `Rata-rata ${formatCurrency(Number(summary.gross_sales) / summary.transactions)}`
                  : undefined
              }
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Ringkasan {periodLabel}
            {outlet ? ` · ${outlets.find((o) => o.id === outlet)?.name}` : ""}
            {Object.keys(summary.by_payment_method).length
              ? " · " +
                Object.entries(summary.by_payment_method)
                  .map(([m, v]) => `${PAYMENT_TYPE_LABELS[m as keyof typeof PAYMENT_TYPE_LABELS] ?? m} ${formatCurrency(v)}`)
                  .join(" · ")
              : ""}
            . Filter status, pembayaran dan pencarian hanya berlaku untuk tabel. Refund dihitung setelah disetujui.
          </p>
          {summary.pending_refunds ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
              {summary.pending_refunds} pengajuan refund/void menunggu persetujuan.{" "}
              <Link href="/sales/refunds" className="font-medium text-primary underline-offset-4 hover:underline">
                Lihat pengajuan
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      {salesRes.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat riwayat penjualan. Muat ulang halaman atau hubungi admin.
        </p>
      ) : (
        <SalesHistoryTable rows={rows} page={page} pageCount={pageCount} total={total} showOutlet={outlets.length > 1}
          canApprove={canApproveRefund(session.profile.role)}
        />
      )}
    </div>
  )
}

function SummaryCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="gap-0 py-4">
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tracking-tight">{value}</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  )
}
