"use server"

import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { loadReceipt } from "@/features/pos/actions"
import type { ReceiptData } from "@/features/pos/types"
import { SALE_STATUS, type SaleStatus } from "./constants"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type SaleDetail = {
  receipt: ReceiptData
  status: SaleStatus
  orderNotes: string | null
  refunds: { refundNumber: string; reason: string; amount: number; approvedAt: string | null }[]
}

/** Receipt + refund history for one sale. RLS limits it to the caller's outlets. */
export async function loadSaleDetail(saleId: string): Promise<ActionResult<SaleDetail>> {
  await getSessionUser()
  if (!UUID.test(saleId)) return { ok: false, error: "Transaksi tidak valid" }

  const supabase = await createClient()
  const [receipt, saleRes, refundsRes] = await Promise.all([
    loadReceipt(saleId),
    supabase.from("sales").select("status, order_notes").eq("id", saleId).maybeSingle(),
    supabase
      .from("sale_refunds")
      .select("refund_number, reason, total_refund_amount, approved_at")
      .eq("sale_id", saleId)
      .order("created_at"),
  ])

  if (!receipt || !saleRes.data) return { ok: false, error: "Transaksi tidak ditemukan" }

  const status = saleRes.data.status as SaleStatus
  return {
    ok: true,
    data: {
      receipt: { ...receipt, statusLabel: SALE_STATUS[status]?.receipt ?? null },
      status,
      orderNotes: saleRes.data.order_notes,
      refunds: (refundsRes.data ?? []).map((r) => ({
        refundNumber: r.refund_number,
        reason: r.reason,
        amount: Number(r.total_refund_amount),
        approvedAt: r.approved_at,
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
