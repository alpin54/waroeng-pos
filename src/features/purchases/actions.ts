"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"

const paymentSchema = z.object({
  purchase_id: z.string().uuid(),
  amount: z.number().positive("Jumlah pembayaran harus lebih dari 0"),
  payment_method: z.enum(["cash", "bank_transfer", "qris", "debit", "other"]),
  reference: z.string().trim().max(100),
  paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid"),
})

export type PurchasePaymentInput = z.infer<typeof paymentSchema>

export async function recordPurchasePayment(
  input: PurchasePaymentInput
): Promise<ActionResult<{ status: string; outstanding: number }>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const parsed = paymentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("record_purchase_payment", {
    p_purchase_id: parsed.data.purchase_id,
    p_amount: parsed.data.amount,
    p_payment_method: parsed.data.payment_method,
    p_reference: parsed.data.reference,
    p_paid_on: parsed.data.paid_on,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/purchases/history")
  revalidatePath("/reports")
  revalidatePath("/dashboard")
  const r = data as { payment_status: string; outstanding: number | string }
  return { ok: true, data: { status: r.payment_status, outstanding: Number(r.outstanding) } }
}
