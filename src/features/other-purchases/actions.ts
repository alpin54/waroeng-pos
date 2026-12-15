"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { otherPurchaseSchema, type OtherPurchaseInput } from "@/lib/validations/other-purchase"

export async function recordOtherPurchase(
  input: OtherPurchaseInput
): Promise<ActionResult<{ invoice_number: string; total_cost: number; payment_status: string }>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = otherPurchaseSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data pembelian tidak valid" }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("record_other_purchase", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/purchases/other")
  revalidatePath("/purchases/history")
  const result = data as { invoice_number: string; total_cost: number | string; payment_status: string }
  return {
    ok: true,
    data: { invoice_number: result.invoice_number, total_cost: Number(result.total_cost), payment_status: result.payment_status },
  }
}
