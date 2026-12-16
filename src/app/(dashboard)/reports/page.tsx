import Link from "next/link"

import { ExportActions, type ExportTable } from "@/components/shared/export-actions"
import { PageHeader } from "@/components/shared/page-header"
import { SummaryCard } from "@/components/shared/summary-card"
import {
  DIMENSIONS,
  PERIODS,
  breakdownTable,
  cashByMethodTable,
  cashFlowTable,
  chickenUsageTable,
  expenseCategoryTable,
  outletComparisonTable,
  periodSalesTable,
  pnlInfoTable,
  profitAndLossTable,
  type ChickenUsageRow,
  type Period,
} from "@/features/reports/build"
import { ReportFilters } from "@/features/reports/report-filters"
import { ReportTable } from "@/features/reports/report-table"
import { resolveReportScope } from "@/features/reports/scope"
import type {
  BreakdownDimension,
  BreakdownRow,
  CashFlowReport,
  FinancialTotals,
  TimeseriesRow,
} from "@/features/reports/types"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDate } from "@/lib/utils/format"
import { createClient } from "@/lib/supabase/server"

const TABS = [
  { key: "laba-rugi", label: "Laba Rugi" },
  { key: "penjualan", label: "Penjualan" },
  { key: "arus-kas", label: "Arus Kas" },
  { key: "ayam", label: "Ayam" },
] as const
type Tab = (typeof TABS)[number]["key"]

type SearchParams = { from?: string; to?: string; outlet?: string; tab?: string; dim?: string; period?: string }

const DAY = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
const MONTH = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
const bucketText = (bucket: string, period: Period) => {
  const d = new Date(`${bucket}T00:00:00Z`)
  if (period === "year") return bucket.slice(0, 4)
  return period === "month" ? MONTH.format(d) : DAY.format(d)
}

function hrefWith(params: SearchParams, patch: Partial<SearchParams>) {
  const next = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...params, ...patch })) if (v) next.set(k, v)
  return `/reports?${next.toString()}`
}

function Chips({ items, active, href }: { items: { key: string; label: string }[]; active: string; href: (k: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1 print:hidden" role="tablist">
      {items.map((i) => (
        <Link
          key={i.key}
          href={href(i.key)}
          scroll={false}
          role="tab"
          aria-selected={i.key === active}
          className={cn(
            "rounded-full border px-3 py-1 text-sm transition-colors",
            i.key === active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"
          )}
        >
          {i.label}
        </Link>
      ))}
    </div>
  )
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const params = await searchParams
  const supabase = await createClient()
  const { outlets, range, outlet, allLabel } = await resolveReportScope(supabase, session, params)

  const tab: Tab = TABS.some((t) => t.key === params.tab) ? (params.tab as Tab) : "laba-rugi"
  const base = { p_start: range.from, p_end: range.to, p_outlet_id: outlet }
  const outletName = outlet ? outlets.find((o) => o.id === outlet)?.name : allLabel
  const periodLabel =
    range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} – ${formatDate(range.to)}`
  const subtitle = `${periodLabel} · ${outletName}`

  let tables: ExportTable[] = []
  let body: React.ReactNode = null
  let error: string | null = null

  if (tab === "laba-rugi") {
    const comparing = !outlet && outlets.length > 1
    const [finRes, expRes, ...outletRes] = await Promise.all([
      supabase.rpc("financial_report", base),
      supabase.rpc("expense_summary", { p_start: range.from, p_end: range.to, p_outlet_id: outlet, p_central_only: false }),
      ...(comparing ? outlets.map((o) => supabase.rpc("financial_report", { ...base, p_outlet_id: o.id })) : []),
    ])
    error = [finRes, expRes, ...outletRes].find((r) => r.error)?.error?.message ?? null
    if (!error) {
      const f = finRes.data as FinancialTotals
      const exp = expRes.data as { total: number; by_category: { category: string; total: number }[] }
      const pnl = profitAndLossTable(f)
      const info = pnlInfoTable(f)
      const expenses = expenseCategoryTable(exp.by_category, exp.total)
      const perOutlet = outletRes.map((r, i) => ({ name: outlets[i].name, f: r.data as FinancialTotals }))
      const central = comparing
        ? Number(f.operating_expenses) - perOutlet.reduce((s, o) => s + Number(o.f.operating_expenses), 0)
        : 0
      const comparison = comparing ? outletComparisonTable(perOutlet, Math.round(central)) : null
      tables = [pnl, ...(comparison ? [comparison] : []), expenses, info]
      body = (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard label="Penjualan bersih" value={formatCurrency(f.net_sales)} />
            <SummaryCard label="HPP" value={formatCurrency(f.cogs)} />
            <SummaryCard
              label="Laba kotor"
              value={formatCurrency(f.gross_profit)}
              note={f.gross_margin_pct === null ? undefined : `Margin ${f.gross_margin_pct}%`}
            />
            <SummaryCard label="Estimasi laba operasional" value={formatCurrency(f.operating_profit)} />
          </div>
          <ReportTable
            table={pnl}
            caption={`Penjualan bersih = penjualan kotor − diskon − retur. Laba operasional = laba kotor − pengeluaran − kerugian persediaan. Pembelian stok tidak dibebankan langsung; biayanya masuk lewat HPP saat terjual. ${
              f.includes_central ? "Termasuk pengeluaran pusat." : "Pengeluaran pusat tidak termasuk saat memilih satu outlet."
            }`}
          />
          {comparison ? <ReportTable table={comparison} /> : null}
          <div className="grid gap-6 lg:grid-cols-2">
            <ReportTable table={expenses} empty="Tidak ada pengeluaran pada periode ini." />
            <ReportTable table={info} />
          </div>
        </div>
      )
    }
  }

  if (tab === "penjualan") {
    const dim = (DIMENSIONS.some((d) => d.key === params.dim) ? params.dim : "product") as BreakdownDimension
    const period = (PERIODS.some((p) => p.key === params.period) ? params.period : "day") as Period
    const [breakRes, seriesRes] = await Promise.all([
      supabase.rpc("sales_breakdown", { ...base, p_dimension: dim, p_limit: 500 }),
      supabase.rpc("report_timeseries", { ...base, p_granularity: period }),
    ])
    error = (breakRes.error ?? seriesRes.error)?.message ?? null
    if (!error) {
      const breakdown = breakdownTable(dim, (breakRes.data ?? []) as BreakdownRow[])
      const series = periodSalesTable((seriesRes.data ?? []) as TimeseriesRow[], period, (b) => bucketText(b, period))
      tables = [breakdown, series]
      body = (
        <div className="space-y-6">
          <div className="space-y-3">
            <Chips items={DIMENSIONS} active={dim} href={(k) => hrefWith(params, { tab, dim: k })} />
            <ReportTable
              table={breakdown}
              caption="Berdasarkan tanggal transaksi; retur dihitung untuk transaksi pada periode ini. Void tidak dihitung. Diskon pesanan dibagi ke item sesuai nilainya."
            />
          </div>
          <div className="space-y-3">
            <Chips items={[...PERIODS]} active={period} href={(k) => hrefWith(params, { tab, period: k })} />
            <ReportTable
              table={series}
              caption="Retur dan HPP retur dicatat pada tanggal disetujui."
              empty="Periode terlalu panjang untuk tampilan ini. Pilih tampilan bulanan atau tahunan."
            />
          </div>
        </div>
      )
    }
  }

  if (tab === "arus-kas") {
    const res = await supabase.rpc("cash_flow_report", base)
    error = res.error?.message ?? null
    if (!error) {
      const r = res.data as CashFlowReport
      const flow = cashFlowTable(r)
      const byMethod = cashByMethodTable(r)
      tables = [flow, byMethod]
      body = (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            <SummaryCard label="Kas masuk" value={formatCurrency(r.cash_in)} />
            <SummaryCard label="Kas keluar" value={formatCurrency(r.cash_out)} />
            <SummaryCard label="Arus kas bersih" value={formatCurrency(r.net_cash_flow)} />
          </div>
          <ReportTable
            table={flow}
            caption="Uang yang benar-benar diterima dan dibayarkan (semua metode), bukan laba. Pembelian dihitung saat dibayar, bukan saat dicatat."
            empty="Tidak ada arus kas pada periode ini."
          />
          <ReportTable table={byMethod} empty="Tidak ada arus kas pada periode ini." />
        </div>
      )
    }
  }

  if (tab === "ayam") {
    const res = await supabase.rpc("chicken_usage_report", base)
    error = res.error?.message ?? null
    if (!error) {
      const usage = chickenUsageTable((res.data ?? []) as ChickenUsageRow[])
      tables = [usage]
      body = (
        <ReportTable
          table={usage}
          caption="Ayam utuh: dibeli dan dipotong (ekor). Potongan: hasil potong, terjual (setelah retur), dan terbuang (pcs). Stok saat ini tidak bergantung pada periode."
          empty="Belum ada item ayam aktif."
        />
      )
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Laporan"
        description={subtitle}
        breadcrumbs={[{ label: "Keuangan" }, { label: "Laporan" }]}
        actions={
          <ExportActions
            filename={`laporan-${tab}-${range.from}_${range.to}`}
            title={`Laporan ${TABS.find((t) => t.key === tab)?.label} - Ayam Penyet`}
            subtitle={subtitle}
            tables={tables}
          />
        }
      />
      <div className="print:hidden">
        <ReportFilters range={range} outlets={outlets} outlet={outlet} allLabel={allLabel} />
      </div>
      <nav className="flex gap-1 border-b print:hidden" aria-label="Jenis laporan">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={hrefWith(params, { tab: t.key, dim: undefined, period: undefined })}
            scroll={false}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              t.key === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error.includes("terlalu panjang")
            ? error
            : "Gagal memuat laporan. Pastikan migrasi terbaru (0026) sudah dijalankan, lalu muat ulang halaman."}
        </p>
      ) : (
        body
      )}
    </div>
  )
}
