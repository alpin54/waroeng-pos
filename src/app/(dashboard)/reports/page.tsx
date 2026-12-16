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
import {
  chickenPurchaseListTable,
  chickenPurchaseStatsTable,
  movementTable,
  opnameTable,
  processingBatchesTable,
  processingByPartTable,
  processingSummaryTable,
  purchaseByLocationTable,
  purchaseBySupplierTable,
  purchaseByStatusTable,
  purchaseSummaryTable,
  transferTable,
  usageByLocationTable,
  valuationByTypeTable,
  valuationTable,
  wasteTable,
  type ChickenProcessingReport,
  type MovementRow,
  type OpnameRow,
  type PurchaseReport,
  type TransferRow,
  type ValuationRow,
  type WasteRow,
} from "@/features/reports/build-inventory"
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
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format"
import { createClient } from "@/lib/supabase/server"

const TABS = [
  { key: "laba-rugi", label: "Laba Rugi" },
  { key: "penjualan", label: "Penjualan" },
  { key: "arus-kas", label: "Arus Kas" },
  { key: "pembelian", label: "Pembelian" },
  { key: "ayam", label: "Ayam" },
  { key: "persediaan", label: "Persediaan" },
] as const

const INVENTORY_VIEWS = [
  { key: "nilai", label: "Nilai Stok" },
  { key: "menipis", label: "Stok Menipis" },
  { key: "mutasi", label: "Mutasi" },
  { key: "transfer", label: "Transfer" },
  { key: "opname", label: "Opname" },
  { key: "terbuang", label: "Terbuang" },
] as const
type InventoryView = (typeof INVENTORY_VIEWS)[number]["key"]
type Tab = (typeof TABS)[number]["key"]

type SearchParams = { from?: string; to?: string; outlet?: string; tab?: string; dim?: string; period?: string; inv?: string }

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

  if (tab === "pembelian") {
    const res = await supabase.rpc("purchase_report", base)
    error = res.error?.message ?? null
    if (!error) {
      const r = res.data as PurchaseReport
      const summary = purchaseSummaryTable(r)
      const stats = chickenPurchaseStatsTable(r)
      const bySupplier = purchaseBySupplierTable(r)
      const byLocation = purchaseByLocationTable(r)
      const byStatus = purchaseByStatusTable(r)
      const list = chickenPurchaseListTable(r)
      tables = [summary, stats, bySupplier, byLocation, byStatus, list]
      body = (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard label="Total pembelian" value={formatCurrency(r.totals.total_cost)} note={`${r.totals.count} faktur`} />
            <SummaryCard label="Belum dibayar" value={formatCurrency(r.totals.outstanding)} />
            <SummaryCard label="Ayam dibeli" value={`${formatNumber(Number(r.totals.chicken_birds))} ekor`} note={`${formatNumber(Number(r.totals.chicken_kg))} kg`} />
            <SummaryCard
              label="Rata-rata harga ayam/kg"
              value={r.totals.avg_price_per_kg === null ? "-" : formatCurrency(r.totals.avg_price_per_kg)}
            />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ReportTable
              table={summary}
              caption="Berdasarkan tanggal faktur. Pembelian menambah persediaan, bukan pengeluaran operasional."
            />
            <ReportTable table={stats} caption="Termasuk biaya tambahan dan diskon faktur." />
          </div>
          <ReportTable table={bySupplier} empty="Tidak ada pembelian pada periode ini." />
          <div className="grid gap-6 lg:grid-cols-2">
            <ReportTable table={byLocation} empty="Tidak ada pembelian pada periode ini." />
            <ReportTable
              table={byStatus}
              caption="Status saat ini, termasuk pembayaran setelah periode berakhir."
              empty="Tidak ada pembelian pada periode ini."
            />
          </div>
          <ReportTable table={list} empty="Tidak ada pembelian ayam pada periode ini." />
        </div>
      )
    }
  }

  if (tab === "ayam") {
    const [usageRes, procRes] = await Promise.all([
      supabase.rpc("chicken_usage_report", base),
      supabase.rpc("chicken_processing_report", base),
    ])
    error = (usageRes.error ?? procRes.error)?.message ?? null
    if (!error) {
      const usage = chickenUsageTable((usageRes.data ?? []) as ChickenUsageRow[])
      const proc = procRes.data as ChickenProcessingReport
      const summary = processingSummaryTable(proc)
      const byPart = processingByPartTable(proc)
      const batches = processingBatchesTable(proc)
      tables = [summary, byPart, usage, batches]
      body = (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <ReportTable
              table={summary}
              caption="Biaya ayam dipotong = biaya dialokasikan ke potongan + susut tidak normal."
            />
            <ReportTable
              table={byPart}
              caption="Standar = jumlah ekor × template pemotongan saat diproses. Biaya dialokasikan dengan bobot per bagian."
              empty="Tidak ada pemotongan pada periode ini."
            />
          </div>
          <ReportTable
            table={usage}
            caption="Ayam utuh: dibeli dan dipotong (ekor). Potongan: hasil potong, terjual (setelah retur), dan terbuang (pcs). Stok saat ini tidak bergantung pada periode."
            empty="Belum ada item ayam aktif."
          />
          <ReportTable table={batches} empty="Tidak ada pemotongan pada periode ini." />
        </div>
      )
    }
  }

  if (tab === "persediaan") {
    const view = (INVENTORY_VIEWS.some((v) => v.key === params.inv) ? params.inv : "nilai") as InventoryView
    const chips = <Chips items={[...INVENTORY_VIEWS]} active={view} href={(k) => hrefWith(params, { tab, inv: k })} />

    if (view === "nilai" || view === "menipis") {
      const res = await supabase.rpc("inventory_valuation_report", { p_outlet_id: outlet })
      error = res.error?.message ?? null
      if (!error) {
        const rows = (res.data ?? []) as ValuationRow[]
        if (view === "nilai") {
          const all = valuationTable(rows)
          const byType = valuationByTypeTable(rows)
          const total = rows.reduce((s, r) => s + Number(r.value), 0)
          tables = [byType, all]
          body = (
            <div className="space-y-6">
              {chips}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <SummaryCard label="Nilai persediaan" value={formatCurrency(total)} />
                <SummaryCard label="Stok menipis" value={formatNumber(rows.filter((r) => r.low).length)} note="item × lokasi" />
                <SummaryCard label="Stok habis" value={formatNumber(rows.filter((r) => Number(r.quantity) <= 0).length)} note="item × lokasi" />
              </div>
              <ReportTable table={byType} caption="Posisi saat ini, tidak bergantung pada periode. Dinilai dengan HPP rata-rata bergerak." />
              <ReportTable table={all} empty="Belum ada saldo persediaan." />
            </div>
          )
        } else {
          const low = valuationTable(
            rows.filter((r) => r.low || Number(r.quantity) <= 0),
            "Stok Menipis & Habis"
          )
          tables = [low]
          body = (
            <div className="space-y-6">
              {chips}
              <ReportTable
                table={low}
                caption="Item dengan stok di bawah atau sama dengan batas minimum, atau habis. Posisi saat ini."
                empty="Tidak ada stok yang menipis."
              />
            </div>
          )
        }
      }
    } else {
      const rpc = { mutasi: "inventory_movement_report", transfer: "stock_transfer_report", opname: "stock_opname_report", terbuang: "waste_report" }[view]
      const res = await supabase.rpc(rpc, base)
      error = res.error?.message ?? null
      if (!error) {
        const data = (res.data ?? []) as unknown[]
        if (view === "mutasi") {
          const rows = data as MovementRow[]
          const movement = movementTable(rows)
          const usage = usageByLocationTable(rows)
          tables = [movement, usage]
          body = (
            <div className="space-y-6">
              {chips}
              <ReportTable
                table={movement}
                caption="Awal + beli + hasil potong − dipotong + transfer masuk − transfer keluar − terpakai jual ± penyesuaian − terbuang = akhir. Beli termasuk saldo awal."
                empty="Tidak ada mutasi pada periode ini."
              />
              <ReportTable table={usage} empty="Tidak ada pemakaian pada periode ini." />
            </div>
          )
        } else if (view === "transfer") {
          const transfers = transferTable(data as TransferRow[])
          tables = [transfers]
          body = (
            <div className="space-y-6">
              {chips}
              <ReportTable
                table={transfers}
                caption="Transfer tidak dihitung sebagai pembelian, penjualan, atau pengeluaran. Selisih kurang dihitung untuk transfer yang sudah diterima."
                empty="Tidak ada transfer pada periode ini."
              />
            </div>
          )
        } else if (view === "opname") {
          const opnames = opnameTable(data as OpnameRow[])
          tables = [opnames]
          body = (
            <div className="space-y-6">
              {chips}
              <ReportTable
                table={opnames}
                caption="Selisih dinilai dengan HPP rata-rata. Hanya opname yang disetujui yang mengubah stok."
                empty="Tidak ada stok opname pada periode ini."
              />
            </div>
          )
        } else {
          const waste = wasteTable(data as WasteRow[])
          tables = [waste]
          body = (
            <div className="space-y-6">
              {chips}
              <ReportTable
                table={waste}
                caption="Nilai = HPP saat dicatat. Termasuk dalam kerugian persediaan di laporan laba rugi."
                empty="Tidak ada barang terbuang pada periode ini."
              />
            </div>
          )
        }
      }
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
            filename={`laporan-${tab}${tab === "persediaan" ? `-${params.inv ?? "nilai"}` : ""}-${range.from}_${range.to}`}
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
            href={hrefWith(params, { tab: t.key, dim: undefined, period: undefined, inv: undefined })}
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
            : "Gagal memuat laporan. Pastikan migrasi terbaru (0028) sudah dijalankan, lalu muat ulang halaman."}
        </p>
      ) : (
        body
      )}
    </div>
  )
}
