import { PageHeader } from "@/components/shared/page-header"
import { SummaryCard } from "@/components/shared/summary-card"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { parseDayRange } from "@/lib/utils/date-range"
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format"
import { CENTRAL } from "@/lib/validations/expense"
import { ExpenseCategoriesDialog } from "@/features/expenses/expense-categories-dialog"
import { ExpenseFilters } from "@/features/expenses/expense-filters"
import { ExpenseFormDialog } from "@/features/expenses/expense-form-dialog"
import { ExpensesTable } from "@/features/expenses/expenses-table"
import type {
  ExpenseCategoryOption,
  ExpensePaymentMethod,
  ExpenseRow,
  ExpenseStatus,
} from "@/features/expenses/types"

const PAGE_SIZE = 25
const NO_OUTLET = "00000000-0000-0000-0000-000000000000"
const CENTRAL_LABEL = "Pusat (semua outlet)"

type SearchParams = { from?: string; to?: string; location?: string; category?: string; status?: string; page?: string }

type RawExpense = {
  id: string
  expense_date: string
  outlet_id: string | null
  category_id: string
  description: string
  amount: number | string
  payment_method: ExpensePaymentMethod
  reference_number: string | null
  notes: string | null
  status: ExpenseStatus
  created_by: string
  voided_by: string | null
  void_reason: string | null
  attachment_url: string | null
  outlets: { name: string } | { name: string }[] | null
  expense_categories: { name: string } | { name: string }[] | null
}

type RawSummary = {
  total: number | string
  count: number
  cash_total: number | string
  by_category: { category: string; total: number | string }[]
}

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const params = await searchParams
  const supabase = await createClient()

  let outletQuery = supabase.from("outlets").select("id, name").eq("is_active", true).order("code")
  if (session.profile.role !== "owner") {
    outletQuery = outletQuery.in("id", session.outletIds.length ? session.outletIds : [NO_OUTLET])
  }
  const [{ data: outletRows }, { data: categoryRows }] = await Promise.all([
    outletQuery,
    supabase.from("expense_categories").select("id, name, is_active").order("sort_order").order("name"),
  ])

  const locations = [
    { value: CENTRAL, label: CENTRAL_LABEL },
    ...(outletRows ?? []).map((o) => ({ value: o.id as string, label: o.name as string })),
  ]
  const categories: ExpenseCategoryOption[] = (categoryRows ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    isActive: c.is_active,
  }))

  const range = parseDayRange(params.from, params.to)
  const location = locations.some((l) => l.value === params.location) ? params.location! : null
  const category = categories.some((c) => c.id === params.category) ? params.category! : null
  const status = params.status === "posted" || params.status === "void" ? params.status : null
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1)

  let query = supabase
    .from("expenses")
    .select(
      `id, expense_date, outlet_id, category_id, description, amount, payment_method, reference_number, notes,
       status, created_by, voided_by, void_reason, attachment_url, outlets(name), expense_categories(name)`,
      { count: "exact" }
    )
    .gte("expense_date", range.from)
    .lte("expense_date", range.to)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (location === CENTRAL) query = query.is("outlet_id", null)
  else if (location) query = query.eq("outlet_id", location)
  if (category) query = query.eq("category_id", category)
  if (status) query = query.eq("status", status)

  const [listRes, summaryRes] = await Promise.all([
    query,
    supabase.rpc("expense_summary", {
      p_start: range.from,
      p_end: range.to,
      p_outlet_id: location && location !== CENTRAL ? location : null,
      p_central_only: location === CENTRAL,
      p_category_id: category,
    }),
  ])

  const raw = (listRes.data ?? []) as RawExpense[]
  const staffIds = [...new Set(raw.flatMap((e) => [e.created_by, e.voided_by]).filter((id): id is string => !!id))]
  const { data: names } = staffIds.length
    ? await supabase.from("v_staff_names").select("id, full_name").in("id", staffIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((names ?? []).map((n) => [n.id, n.full_name]))

  const rows: ExpenseRow[] = raw.map((e) => ({
    id: e.id,
    date: e.expense_date,
    locationName: e.outlet_id ? (one(e.outlets)?.name ?? "-") : "Pusat",
    categoryId: e.category_id,
    categoryName: one(e.expense_categories)?.name ?? "-",
    description: e.description,
    amount: Number(e.amount),
    paymentMethod: e.payment_method,
    referenceNumber: e.reference_number,
    notes: e.notes,
    status: e.status,
    createdBy: nameById.get(e.created_by) ?? "-",
    voidReason: e.void_reason,
    voidedBy: e.voided_by ? (nameById.get(e.voided_by) ?? null) : null,
    hasAttachment: Boolean(e.attachment_url),
  }))

  const summary = summaryRes.data as RawSummary | null
  const topCategory = summary?.by_category[0]
  const total = listRes.count ?? 0
  const periodLabel = range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} – ${formatDate(range.to)}`

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pengeluaran"
        description="Biaya operasional pusat dan per outlet. Pembelian stok dicatat di menu Pembelian dan tidak dihitung di sini."
        breadcrumbs={[{ label: "Keuangan" }, { label: "Pengeluaran" }]}
        actions={
          <div className="flex gap-2">
            <ExpenseCategoriesDialog categories={categories} />
            <ExpenseFormDialog
              locations={locations}
              categories={categories}
              defaultLocation={location ?? locations[1]?.value ?? CENTRAL}
            />
          </div>
        }
      />

      <ExpenseFilters
        range={range}
        locations={locations}
        location={location}
        categories={categories}
        category={category}
        status={status}
      />

      {listRes.error || summaryRes.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat data pengeluaran. Pastikan migrasi terbaru sudah dijalankan, lalu muat ulang halaman.
        </p>
      ) : (
        <>
          {summary ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <SummaryCard label="Total Pengeluaran" value={formatCurrency(summary.total)} />
                <SummaryCard label="Jumlah Transaksi" value={formatNumber(summary.count)} />
                <SummaryCard
                  label="Dibayar Tunai"
                  value={formatCurrency(summary.cash_total)}
                  note="Mengurangi kas di buku kas"
                />
                <SummaryCard
                  label="Kategori Terbesar"
                  value={topCategory ? formatCurrency(topCategory.total) : "-"}
                  note={topCategory?.category}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Ringkasan {periodLabel}. Pengeluaran yang dibatalkan tidak dihitung.
              </p>
            </div>
          ) : null}
          <ExpensesTable
            rows={rows}
            categories={categories}
            page={page}
            pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
            total={total}
          />
        </>
      )}
    </div>
  )
}
