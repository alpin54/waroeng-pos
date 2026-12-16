"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { assertOutletAccess, assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { holdOrderSchema, type HoldOrderInput } from "@/lib/validations/pos"
import { parseHeldCart } from "./held-order-utils"
import type { ResumedOrder } from "./types"

const idSchema = z.string().uuid()

export async function holdOrder(input: HoldOrderInput): Promise<ActionResult<{ id: string }>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])

  const parsed = holdOrderSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data pesanan tidak valid" }
  }
  try {
    assertOutletAccess(session, parsed.data.outlet_id)
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("hold_pos_order", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/pos")
  return { ok: true, data: { id: parsed.data.id } }
}

export async function resumeHeldOrder(id: string): Promise<ActionResult<ResumedOrder>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Pesanan tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("resume_held_order", { p_id: id })
  if (error) return { ok: false, error: toUserMessage(error) }

  const row = data as {
    id: string
    order_type: ResumedOrder["orderType"]
    table_number: string | null
    label: string | null
    cart: unknown
  }
  revalidatePath("/pos")
  return {
    ok: true,
    data: {
      id: row.id,
      orderType: row.order_type,
      tableNumber: row.table_number,
      label: row.label,
      ...parseHeldCart(row.cart),
    },
  }
}

export async function cancelHeldOrder(id: string, reason: string): Promise<ActionResult<null>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Pesanan tidak valid" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("cancel_held_order", { p_id: id, p_reason: reason.trim().slice(0, 200) })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/pos")
  return { ok: true, data: null }
}
