import { PageHeader } from "@/components/shared/page-header"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { dayRangeToInstants, parseDayRange } from "@/lib/utils/date-range"
import { ShiftFilters } from "@/features/shifts/shift-filters"
import { ShiftsTable, type ShiftRow } from "@/features/shifts/shifts-table"

const PAGE_SIZE = 25
const NO_OUTLET = "00000000-0000-0000-0000-000000000000"

type SearchParams = { from?: string; to?: string; outlet?: string; status?: string; page?: string }

type RawShift = {
  id: string
  outlet_id: string
  cashier_id: string
  opened_at: string
  closed_at: string | null
  status: "open" | "closed"
  opening_cash: number | string
  expected_cash: number | string | null
  closing_cash: number | string | null
  cash_difference: number | string | null
  closing_notes: string | null
  close_summary: { transactions?: number; gross_sales?: number | string } | null
  outlets: { name: string } | { name: string }[] | null
}

const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v))

export default async function ShiftsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const params = await searchParams
  const supabase = await createClient()
  const isCashier = session.profile.role === "cashier"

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
  const status = params.status === "open" || params.status === "closed" ? params.status : null
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1)

  // Open shifts are always listed (they may have started before the range).
  let query = supabase
    .from("cashier_shifts")
    .select(
      `id, outlet_id, cashier_id, opened_at, closed_at, status, opening_cash, expected_cash, closing_cash,
       cash_difference, closing_notes, close_summary, outlets(name)`,
      { count: "exact" }
    )
    .order("status", { ascending: true }) // enum order: open before closed
    .order("opened_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

  if (status === "open") query = query.eq("status", "open")
  else if (status === "closed") query = query.eq("status", "closed").gte("opened_at", start).lt("opened_at", end)
  else query = query.or(`status.eq.open,and(opened_at.gte."${start}",opened_at.lt."${end}")`)
  if (outlet) query = query.eq("outlet_id", outlet)
  if (isCashier) query = query.eq("cashier_id", session.id)

  const { data, count, error } = await query
  const raw = (data ?? []) as RawShift[]

  const cashierIds = [...new Set(raw.map((s) => s.cashier_id))]
  const { data: names } = cashierIds.length
    ? await supabase.from("v_staff_names").select("id, full_name").in("id", cashierIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((names ?? []).map((n) => [n.id, n.full_name]))

  const rows: ShiftRow[] = raw.map((s) => ({
    id: s.id,
    outletName: one(s.outlets)?.name ?? "-",
    cashierName: nameById.get(s.cashier_id) ?? "-",
    openedAt: s.opened_at,
    closedAt: s.closed_at,
    status: s.status,
    openingCash: Number(s.opening_cash),
    transactions: s.close_summary?.transactions ?? null,
    grossSales: num(s.close_summary?.gross_sales),
    expectedCash: num(s.expected_cash),
    closingCash: num(s.closing_cash),
    difference: num(s.cash_difference),
    notes: s.closing_notes,
    canClose: s.status === "open" && (!isCashier || s.cashier_id === session.id),
  }))

  const total = count ?? 0

  return (
    <div className="space-y-4">
      <PageHeader
        title="Shift Kasir"
        description={
          isCashier
            ? "Riwayat shift Anda beserta hasil rekonsiliasi kas."
            : "Pembukaan, penutupan dan rekonsiliasi kas per shift. Shift yang masih terbuka selalu ditampilkan."
        }
        breadcrumbs={[{ label: "Utama" }, { label: "Shift Kasir" }]}
      />
      <ShiftFilters range={range} outlets={outlets} outlet={outlet} status={status} />
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat data shift. Pastikan migrasi terbaru sudah dijalankan, lalu muat ulang halaman.
        </p>
      ) : (
        <ShiftsTable
          rows={rows}
          page={page}
          pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          total={total}
          showOutlet={outlets.length > 1}
        />
      )}
    </div>
  )
}
