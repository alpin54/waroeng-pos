import { redirect } from "next/navigation"

import { PageHeader } from "@/components/shared/page-header"
import { SummaryCard } from "@/components/shared/summary-card"
import { ChartCard, PairedBars, RankedBars, TrendChart } from "@/features/dashboard/charts"
import {
  ChickenStock,
  LowStock,
  OpenShifts,
  PendingTransfers,
  RecentPurchases,
  RecentSales,
  type DashboardSnapshot,
} from "@/features/dashboard/widgets"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { ReportFilters } from "@/features/reports/report-filters"
import { bucketLabel, resolveReportScope } from "@/features/reports/scope"
import type { BreakdownRow, FinancialTotals, TimeseriesRow } from "@/features/reports/types"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { jakartaDay } from "@/lib/utils/date-range"
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format"

type Summary = FinancialTotals & {
  sales_today: number
  sales_this_month: number
  purchases_total: number
  purchase_count: number
}

type ChickenUsage = { item_id: string; name: string; type: string; sold: number; wasted: number; on_hand: number }

const num = (v: unknown) => Number(v ?? 0)

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; outlet?: string }>
}) {
  const session = await getSessionUser()
  if (session.profile.role === "cashier") redirect("/pos")
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const today = jakartaDay()
  const { outlets, range, outlet, granularity, allLabel } = await resolveReportScope(supabase, session, await searchParams, {
    from: `${today.slice(0, 8)}01`,
    to: today,
  })
  const base = { p_start: range.from, p_end: range.to, p_outlet_id: outlet }

  const [summaryRes, snapshotRes, seriesRes, outletRes, productRes, methodRes, chickenRes] = await Promise.all([
    supabase.rpc("dashboard_summary", base),
    supabase.rpc("dashboard_snapshot", { p_outlet_id: outlet }),
    supabase.rpc("report_timeseries", { ...base, p_granularity: granularity }),
    supabase.rpc("sales_breakdown", { ...base, p_dimension: "outlet", p_limit: 20 }),
    supabase.rpc("sales_breakdown", { ...base, p_dimension: "product", p_limit: 8 }),
    supabase.rpc("sales_breakdown", { ...base, p_dimension: "payment_method", p_limit: 10 }),
    supabase.rpc("chicken_usage_report", base),
  ])

  const error = [summaryRes, snapshotRes, seriesRes, outletRes, productRes, methodRes, chickenRes].find((r) => r.error)?.error
  const periodLabel =
    range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} – ${formatDate(range.to)}`

  const header = (
    <PageHeader
      title="Dashboard"
      description={`Ringkasan bisnis ${periodLabel}${outlet ? ` · ${outlets.find((o) => o.id === outlet)?.name}` : ""}`}
      breadcrumbs={[{ label: "Dashboard" }]}
    />
  )
  const filters = <ReportFilters range={range} outlets={outlets} outlet={outlet} allLabel={allLabel} />

  if (error) {
    return (
      <div className="space-y-4">
        {header}
        {filters}
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat dashboard. Pastikan migrasi terbaru (0026) sudah dijalankan, lalu muat ulang halaman.
        </p>
      </div>
    )
  }

  const s = summaryRes.data as Summary
  const snapshot = snapshotRes.data as DashboardSnapshot
  const series = ((seriesRes.data ?? []) as TimeseriesRow[]).map((r) => ({
    label: bucketLabel(r.bucket, granularity),
    net_sales: num(r.net_sales),
    cogs: num(r.cogs),
    expenses: num(r.expenses),
    gross_profit: num(r.gross_profit),
    operating_profit: num(r.operating_profit),
    transactions: num(r.transactions),
  }))
  const hasSales = series.some((r) => r.transactions > 0 || r.net_sales !== 0)
  const byOutlet = ((outletRes.data ?? []) as BreakdownRow[]).map((r) => ({
    label: r.label,
    net_sales: num(r.net_sales),
    gross_profit: num(r.gross_profit),
    transactions: num(r.transactions),
  }))
  const products = ((productRes.data ?? []) as BreakdownRow[])
    .map((r) => ({ label: r.label, quantity: num(r.quantity), net_sales: num(r.net_sales) }))
    .sort((a, b) => b.quantity - a.quantity)
  const methods = ((methodRes.data ?? []) as BreakdownRow[]).map((r) => ({
    label: PAYMENT_TYPE_LABELS[r.key as keyof typeof PAYMENT_TYPE_LABELS] ?? r.key,
    net_sales: num(r.net_sales),
    transactions: num(r.transactions),
  }))
  const totalPaid = methods.reduce((sum, m) => sum + m.net_sales, 0)
  const methodsWithShare = methods.map((m) => ({
    ...m,
    share: totalPaid > 0 ? `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format((m.net_sales / totalPaid) * 100)}%` : "-",
  }))
  const chicken = ((chickenRes.data ?? []) as ChickenUsage[])
    .filter((c) => c.type === "chicken_part")
    .map((c) => ({ label: c.name, sold: num(c.sold), wasted: num(c.wasted), on_hand: num(c.on_hand) }))
  const chickenUsed = chicken.some((c) => c.sold || c.wasted)
  const scopeNote = s.includes_central ? "Termasuk pengeluaran pusat." : "Tanpa pengeluaran pusat."

  return (
    <div className="space-y-4">
      {header}
      {filters}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard label="Penjualan hari ini" value={formatCurrency(s.sales_today)} note="Penjualan bersih" />
        <SummaryCard label="Penjualan bulan ini" value={formatCurrency(s.sales_this_month)} note="Penjualan bersih" />
        <SummaryCard
          label="Total transaksi"
          value={formatNumber(s.transactions)}
          note={s.void_count ? `${formatNumber(s.void_count)} void tidak dihitung` : periodLabel}
        />
        <SummaryCard label="Rata-rata nilai transaksi" value={formatCurrency(s.average_transaction)} note="Setelah diskon" />
        <SummaryCard
          label="Total pembelian"
          value={formatCurrency(s.purchases_total)}
          note={`${formatNumber(s.purchase_count)} faktur · masuk ke stok, bukan biaya`}
        />
        <SummaryCard label="Pengeluaran operasional" value={formatCurrency(s.operating_expenses)} note={scopeNote} />
        <SummaryCard
          label="Laba kotor"
          value={formatCurrency(s.gross_profit)}
          note={s.gross_margin_pct === null ? "Penjualan bersih − HPP" : `Margin ${formatNumber(s.gross_margin_pct)}%`}
        />
        <SummaryCard
          label="Estimasi laba bersih"
          value={formatCurrency(s.operating_profit)}
          note={Number(s.inventory_losses) ? `Termasuk kerugian stok ${formatCurrency(s.inventory_losses)}` : "Laba kotor − pengeluaran"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          title="Tren penjualan bersih"
          description={granularity === "day" ? "Per hari" : "Per bulan"}
          columns={[
            { key: "label", label: "Periode" },
            { key: "transactions", label: "Transaksi", format: "number" },
            { key: "net_sales", label: "Penjualan bersih", format: "currency" },
          ]}
          rows={hasSales ? series : []}
        >
          <TrendChart data={series} xKey="label" series={[{ key: "net_sales", label: "Penjualan bersih" }]} />
        </ChartCard>

        <ChartCard
          title="Penjualan vs HPP vs pengeluaran"
          description="Satu sumbu, dalam rupiah"
          columns={[
            { key: "label", label: "Periode" },
            { key: "net_sales", label: "Penjualan bersih", format: "currency" },
            { key: "cogs", label: "HPP", format: "currency" },
            { key: "expenses", label: "Pengeluaran", format: "currency" },
          ]}
          rows={hasSales || series.some((r) => r.expenses) ? series : []}
        >
          <TrendChart
            data={series}
            xKey="label"
            series={[
              { key: "net_sales", label: "Penjualan bersih" },
              { key: "cogs", label: "HPP" },
              { key: "expenses", label: "Pengeluaran" },
            ]}
          />
        </ChartCard>

        <ChartCard
          title="Tren laba"
          description="Laba kotor dan estimasi laba bersih"
          columns={[
            { key: "label", label: "Periode" },
            { key: "gross_profit", label: "Laba kotor", format: "currency" },
            { key: "operating_profit", label: "Estimasi laba bersih", format: "currency" },
          ]}
          rows={hasSales || series.some((r) => r.expenses) ? series : []}
        >
          <TrendChart
            data={series}
            xKey="label"
            series={[
              { key: "gross_profit", label: "Laba kotor" },
              { key: "operating_profit", label: "Estimasi laba bersih" },
            ]}
          />
        </ChartCard>

        {outlets.length > 1 && !outlet ? (
          <ChartCard
            title="Perbandingan outlet"
            description="Penjualan bersih per outlet"
            columns={[
              { key: "label", label: "Outlet" },
              { key: "transactions", label: "Transaksi", format: "number" },
              { key: "net_sales", label: "Penjualan bersih", format: "currency" },
              { key: "gross_profit", label: "Laba kotor", format: "currency" },
            ]}
            rows={byOutlet}
          >
            <RankedBars
              data={byOutlet}
              labelKey="label"
              valueKey="net_sales"
              valueLabel="Penjualan bersih"
              extra={[
                { key: "gross_profit", label: "Laba kotor", format: "currency" },
                { key: "transactions", label: "Transaksi", format: "number" },
              ]}
            />
          </ChartCard>
        ) : null}

        <ChartCard
          title="Produk terlaris"
          description="Jumlah terjual setelah refund"
          columns={[
            { key: "label", label: "Produk" },
            { key: "quantity", label: "Terjual", format: "number" },
            { key: "net_sales", label: "Penjualan bersih", format: "currency" },
          ]}
          rows={products}
        >
          <RankedBars
            data={products}
            labelKey="label"
            valueKey="quantity"
            valueLabel="Terjual"
            format="number"
            extra={[{ key: "net_sales", label: "Penjualan bersih", format: "currency" }]}
          />
        </ChartCard>

        <ChartCard
          title="Metode pembayaran"
          description="Diterima dikurangi refund"
          columns={[
            { key: "label", label: "Metode" },
            { key: "transactions", label: "Transaksi", format: "number" },
            { key: "net_sales", label: "Jumlah", format: "currency" },
            { key: "share", label: "Porsi" },
          ]}
          rows={methodsWithShare}
        >
          <RankedBars
            data={methodsWithShare}
            labelKey="label"
            valueKey="net_sales"
            valueLabel="Jumlah"
            extra={[{ key: "transactions", label: "Transaksi", format: "number" }]}
          />
        </ChartCard>

        <ChartCard
          title="Pemakaian potongan ayam"
          description="Terjual dan terbuang pada periode ini"
          columns={[
            { key: "label", label: "Bagian" },
            { key: "sold", label: "Terjual", format: "number" },
            { key: "wasted", label: "Terbuang", format: "number" },
            { key: "on_hand", label: "Stok saat ini", format: "number" },
          ]}
          rows={chickenUsed ? chicken : []}
          empty="Belum ada pemakaian potongan ayam pada periode ini."
        >
          <PairedBars
            data={chicken}
            labelKey="label"
            series={[
              { key: "sold", label: "Terjual" },
              { key: "wasted", label: "Terbuang" },
            ]}
          />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <RecentSales rows={snapshot.recent_sales} showOutlet={outlets.length > 1 && !outlet} />
        <RecentPurchases rows={snapshot.recent_purchases} />
        <LowStock rows={snapshot.low_stock} total={snapshot.low_stock_count} />
        <ChickenStock rows={snapshot.chicken_stock} />
        <PendingTransfers rows={snapshot.pending_transfers} total={snapshot.pending_transfer_count} />
        <OpenShifts rows={snapshot.open_shifts} />
      </div>
    </div>
  )
}
