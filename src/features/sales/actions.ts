"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { canApproveRefund } from "@/types/auth"
import { loadReceipt } from "@/features/pos/actions"
import type { ReceiptData } from "@/features/pos/types"
import { SALE_STATUS, type RefundKind, type RefundStatus, type SaleStatus } from "./constants"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type PaymentType = "cash" | "qris" | "bank_transfer" | "debit" | "other"

export type SaleDetailItem = {
  id: string
  name: string
  quantity: number
  lineTotal: number
  /** Quantity not yet refunded or reserved by a pending request. */
  refundable: number
}

export type SaleDetailRefund = {
  id: string
  refundNumber: string
  kind: RefundKind
  status: RefundStatus
  method: PaymentType
  reason: string
  amount: number
  requestedBy: string
  createdAt: string
  approvedAt: string | null
  rejectionReason: string | null
}

export type SaleDetail = {
  receipt: ReceiptData
  status: SaleStatus
  orderNotes: string | null
  subtotal: number
  grandTotal: number
  items: SaleDetailItem[]
  paymentMethods: PaymentType[]
  refunds: SaleDetailRefund[]
}

type RawRefund = {
  id: string
  refund_number: string
  kind: RefundKind
  status: RefundStatus
  refund_method: PaymentType
  reason: string
  total_refund_amount: number | string
  requested_by: string
  created_at: string
  approved_at: string | null
  rejection_reason: string | null
  sale_refund_items: { sale_item_id: string; quantity: number | string }[]
}

/** Receipt, items with refundable quantities and refund history. RLS limits it to the caller's outlets. */
export async function loadSaleDetail(saleId: string): Promise<ActionResult<SaleDetail>> {
  await getSessionUser()
  if (!UUID.test(saleId)) return { ok: false, error: "Transaksi tidak valid" }

  const supabase = await createClient()
  const [receipt, saleRes, refundsRes] = await Promise.all([
    loadReceipt(saleId),
    supabase
      .from("sales")
      .select(
        `status, order_notes, subtotal, grand_total,
         sale_items(id, product_name_snapshot, quantity, line_total, created_at),
         sale_payments(payment_method)`
      )
      .eq("id", saleId)
      .maybeSingle(),
    supabase
      .from("sale_refunds")
      .select(
        `id, refund_number, kind, status, refund_method, reason, total_refund_amount, requested_by,
         created_at, approved_at, rejection_reason, sale_refund_items(sale_item_id, quantity)`
      )
      .eq("sale_id", saleId)
      .order("created_at"),
  ])

  if (!receipt || !saleRes.data) return { ok: false, error: "Transaksi tidak ditemukan" }

  const sale = saleRes.data as {
    status: SaleStatus
    order_notes: string | null
    subtotal: number | string
    grand_total: number | string
    sale_items: { id: string; product_name_snapshot: string; quantity: number | string; line_total: number | string; created_at: string }[]
    sale_payments: { payment_method: PaymentType }[]
  }
  const refunds = (refundsRes.data ?? []) as RawRefund[]

  const reserved = new Map<string, number>()
  for (const r of refunds) {
    if (r.status === "rejected") continue
    for (const i of r.sale_refund_items) reserved.set(i.sale_item_id, (reserved.get(i.sale_item_id) ?? 0) + Number(i.quantity))
  }

  const requesterIds = [...new Set(refunds.map((r) => r.requested_by))]
  const { data: names } = requesterIds.length
    ? await supabase.from("v_staff_names").select("id, full_name").in("id", requesterIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((names ?? []).map((n) => [n.id, n.full_name]))

  return {
    ok: true,
    data: {
      receipt: { ...receipt, statusLabel: SALE_STATUS[sale.status]?.receipt ?? null },
      status: sale.status,
      orderNotes: sale.order_notes,
      subtotal: Number(sale.subtotal),
      grandTotal: Number(sale.grand_total),
      items: [...sale.sale_items]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((i) => ({
          id: i.id,
          name: i.product_name_snapshot,
          quantity: Number(i.quantity),
          lineTotal: Number(i.line_total),
          refundable: Math.max(0, Number(i.quantity) - (reserved.get(i.id) ?? 0)),
        })),
      paymentMethods: [...new Set(sale.sale_payments.map((p) => p.payment_method))],
      refunds: refunds.map((r) => ({
        id: r.id,
        refundNumber: r.refund_number,
        kind: r.kind,
        status: r.status,
        method: r.refund_method,
        reason: r.reason,
        amount: Number(r.total_refund_amount),
        requestedBy: nameById.get(r.requested_by) ?? "-",
        createdAt: r.created_at,
        approvedAt: r.approved_at,
        rejectionReason: r.rejection_reason,
      })),
    },
  }
}

/** Logs the reprint in the audit trail and returns the copy label to print. */
export async function recordReceiptReprint(saleId: string): Promise<ActionResult<{ copyLabel: string }>> {
  await getSessionUser()
  if (!UUID.test(saleId)) return { ok: false, error: "Transaksi tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("log_receipt_reprint", { p_sale_id: saleId })
  if (error) return { ok: false, error: toUserMessage(error) }

  return { ok: true, data: { copyLabel: `CETAK ULANG #${Number(data)}` } }
}

// ---------------------------------------------------------------------
// Refund / void

const refundRequestSchema = z
  .object({
    saleId: z.string().uuid(),
    kind: z.enum(["refund", "void"]),
    reason: z.string().trim().min(3, "Alasan wajib diisi (minimal 3 karakter)").max(500),
    refundMethod: z.enum(["cash", "qris", "bank_transfer", "debit", "other"]).nullable(),
    restock: z.boolean(),
    items: z
      .array(
        z.object({
          saleItemId: z.string().uuid(),
          quantity: z.number().positive().max(10000),
          restock: z.boolean(),
        })
      )
      .max(200),
    idempotencyKey: z.string().uuid(),
  })
  .refine((v) => v.kind === "void" || v.items.length > 0, { message: "Pilih minimal satu item untuk direfund" })

export type RefundRequestInput = z.input<typeof refundRequestSchema>

function revalidateSales() {
  revalidatePath("/sales/history")
  revalidatePath("/sales/refunds")
  revalidatePath("/sales/shifts")
  revalidatePath("/pos")
}

export async function requestRefund(
  input: RefundRequestInput
): Promise<ActionResult<{ refundNumber: string; status: RefundStatus }>> {
  const session = await getSessionUser()
  const parsed = refundRequestSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data refund tidak valid" }
  const data = parsed.data

  const supabase = await createClient()
  const { data: result, error } = await supabase.rpc("request_sale_refund", {
    p_payload: {
      sale_id: data.saleId,
      kind: data.kind,
      reason: data.reason,
      refund_method: data.refundMethod,
      restock: data.restock,
      idempotency_key: data.idempotencyKey,
      items: data.items.map((i) => ({ sale_item_id: i.saleItemId, quantity: i.quantity, restock: i.restock })),
      // Owner/admin process directly; the database re-checks the role.
      auto_approve: canApproveRefund(session.profile.role),
    },
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateSales()
  const r = result as { refund_number: string; status: RefundStatus }
  return { ok: true, data: { refundNumber: r.refund_number, status: r.status } }
}

export async function approveRefund(refundId: string): Promise<ActionResult<{ refundNumber: string }>> {
  const session = await getSessionUser()
  if (!canApproveRefund(session.profile.role)) return { ok: false, error: "Hanya owner atau admin yang dapat menyetujui refund." }
  if (!UUID.test(refundId)) return { ok: false, error: "Pengajuan tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("approve_sale_refund", { p_refund_id: refundId })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateSales()
  return { ok: true, data: { refundNumber: (data as { refund_number: string }).refund_number } }
}

export async function rejectRefund(refundId: string, reason: string): Promise<ActionResult> {
  const session = await getSessionUser()
  if (!canApproveRefund(session.profile.role)) return { ok: false, error: "Hanya owner atau admin yang dapat menolak refund." }
  if (!UUID.test(refundId)) return { ok: false, error: "Pengajuan tidak valid" }
  const why = reason.trim()
  if (why.length < 3) return { ok: false, error: "Alasan penolakan wajib diisi" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("reject_sale_refund", { p_refund_id: refundId, p_reason: why.slice(0, 500) })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateSales()
  return { ok: true, data: undefined }
}
