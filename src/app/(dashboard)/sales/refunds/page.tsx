import { PageHeader } from "@/components/shared/page-header"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { canApproveRefund } from "@/types/auth"
import type { PaymentType } from "@/features/sales/actions"
import type { RefundKind, RefundStatus } from "@/features/sales/constants"
import { RefundFilters, RefundsTable, type RefundRow } from "@/features/sales/refunds-table"

const PAGE_SIZE = 25
const NO_OUTLET = "00000000-0000-0000-0000-000000000000"
const STATUSES: RefundStatus[] = ["pending", "approved", "rejected"]

type RawRefund = {
  id: string
  refund_number: string
  kind: RefundKind
  status: RefundStatus
  refund_method: PaymentType
  reason: string
  total_refund_amount: number | string
  requested_by: string
  approved_by: string | null
  approved_at: string | null
  rejected_by: string | null
  rejected_at: string | null
  rejection_reason: string | null
  created_at: string
  sales:
    | { invoice_number: string; outlets: { name: string } | { name: string }[] | null }
    | { invoice_number: string; outlets: { name: string } | { name: string }[] | null }[]
    | null
}

export default async function RefundsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; outlet?: string; page?: string }>
}) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const params = await searchParams
  const supabase = await createClient()
  const canApprove = canApproveRefund(session.profile.role)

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

  const status = params.status === "all" ? "all" : STATUSES.includes(params.status as RefundStatus) ? params.status! : "pending"
  const outlet = outlets.some((o) => o.id === params.outlet) ? params.outlet! : null
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1)

  let query = supabase
    .from("sale_refunds")
    .select(
      `id, refund_number, kind, status, refund_method, reason, total_refund_amount, requested_by,
       approved_by, approved_at, rejected_by, rejected_at, rejection_reason, created_at,
       sales!inner(invoice_number, outlet_id, outlets(name))`,
      { count: "exact" }
    )
    .order("created_at", { ascending: status === "pending" }) // oldest pending first
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (status !== "all") query = query.eq("status", status)
  if (outlet) query = query.eq("sales.outlet_id", outlet)

  const { data, count, error } = await query
  const raw = (data ?? []) as RawRefund[]

  const staffIds = [...new Set(raw.flatMap((r) => [r.requested_by, r.approved_by, r.rejected_by]).filter(Boolean))] as string[]
  const { data: names } = staffIds.length
    ? await supabase.from("v_staff_names").select("id, full_name").in("id", staffIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((names ?? []).map((n) => [n.id, n.full_name]))

  const rows: RefundRow[] = raw.map((r) => {
    const sale = one(r.sales)
    const decider = r.approved_by ?? r.rejected_by
    return {
      id: r.id,
      refundNumber: r.refund_number,
      invoiceNumber: sale?.invoice_number ?? "-",
      outletName: one(sale?.outlets ?? null)?.name ?? "-",
      kind: r.kind,
      status: r.status,
      method: r.refund_method,
      reason: r.reason,
      amount: Number(r.total_refund_amount),
      requestedBy: nameById.get(r.requested_by) ?? "-",
      createdAt: r.created_at,
      decidedBy: decider ? (nameById.get(decider) ?? "-") : null,
      decidedAt: r.approved_at ?? r.rejected_at,
      rejectionReason: r.rejection_reason,
    }
  })

  const total = count ?? 0

  return (
    <div className="space-y-4">
      <PageHeader
        title="Refund & Void"
        description={
          canApprove
            ? "Tinjau pengajuan refund dan void dari kasir. Persetujuan mengembalikan stok dan mencatat dana keluar."
            : "Status pengajuan refund dan void di outlet Anda. Ajukan dari detail transaksi di Riwayat Penjualan."
        }
        breadcrumbs={[{ label: "Utama" }, { label: "Refund & Void" }]}
      />
      <RefundFilters outlets={outlets} outlet={outlet} status={status} />
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat pengajuan refund. Pastikan migrasi terbaru sudah dijalankan, lalu muat ulang halaman.
        </p>
      ) : (
        <RefundsTable
          rows={rows}
          canApprove={canApprove}
          showOutlet={outlets.length > 1}
          page={page}
          pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          total={total}
        />
      )}
    </div>
  )
}
