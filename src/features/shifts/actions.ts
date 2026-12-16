"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { assertOutletAccess, assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import type { CloseShiftResult, ShiftFigures } from "./types"

const amount = z.number().int("Nominal harus bilangan bulat").min(0, "Nominal tidak boleh negatif").max(1_000_000_000_000)
const notes = z.string().trim().max(500, "Catatan maksimal 500 karakter").optional().default("")

const openSchema = z.object({ outletId: z.string().uuid(), openingCash: amount, notes })
const closeSchema = z.object({ shiftId: z.string().uuid(), closingCash: amount, notes })

function toNumbers<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) {
    if (k === "by_payment_method" && v && typeof v === "object") {
      out[k] = Object.fromEntries(Object.entries(v).map(([m, n]) => [m, Number(n)]))
    } else if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && k !== "status") {
      out[k] = Number(v)
    } else {
      out[k] = v
    }
  }
  return out as T
}

export async function openShift(input: z.input<typeof openSchema>): Promise<ActionResult<{ shiftId: string }>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const parsed = openSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  try {
    assertOutletAccess(session, parsed.data.outletId)
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("open_cashier_shift", {
    p_outlet_id: parsed.data.outletId,
    p_opening_cash: parsed.data.openingCash,
    p_notes: parsed.data.notes,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/pos")
  revalidatePath("/sales/shifts")
  return { ok: true, data: { shiftId: (data as { shift_id: string }).shift_id } }
}

export async function closeShift(input: z.input<typeof closeSchema>): Promise<ActionResult<CloseShiftResult>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  const parsed = closeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("close_cashier_shift", {
    p_shift_id: parsed.data.shiftId,
    p_closing_cash: parsed.data.closingCash,
    p_notes: parsed.data.notes,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath("/pos")
  revalidatePath("/sales/shifts")
  return { ok: true, data: toNumbers(data as CloseShiftResult) }
}

export async function loadShiftSummary(shiftId: string): Promise<ActionResult<ShiftFigures>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])
  if (!z.string().uuid().safeParse(shiftId).success) return { ok: false, error: "Shift tidak valid" }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("cashier_shift_summary", { p_shift_id: shiftId })
  if (error) return { ok: false, error: toUserMessage(error) }
  return { ok: true, data: toNumbers(data as ShiftFigures) }
}
