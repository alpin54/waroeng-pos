"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import {
  openingBalanceSchema,
  opnameRejectSchema,
  opnameSchema,
  wasteSchema,
  type OpeningBalanceInput,
  type OpnameInput,
  type WasteInput,
} from "@/lib/validations/inventory"

async function authorize() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return createClient()
}

function refresh() {
  for (const path of [
    "/inventory/opname",
    "/inventory/chicken-stock",
    "/inventory/ingredient-stock",
    "/inventory/movements",
    "/reports",
    "/dashboard",
  ]) {
    revalidatePath(path)
  }
}

export async function submitStockOpname(
  input: OpnameInput
): Promise<ActionResult<{ opname_id: string; opname_number: string }>> {
  const parsed = opnameSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("submit_stock_opname", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  refresh()
  return { ok: true, data: data as { opname_id: string; opname_number: string } }
}

export async function approveStockOpname(opnameId: string): Promise<ActionResult<{ movements: number }>> {
  const supabase = await authorize()
  const { data, error } = await supabase.rpc("approve_stock_opname", { p_opname_id: opnameId })
  if (error) return { ok: false, error: toUserMessage(error) }

  refresh()
  return { ok: true, data: { movements: Number((data as { movements: number }).movements) } }
}

export async function rejectStockOpname(input: { opname_id: string; reason: string }): Promise<ActionResult> {
  const parsed = opnameRejectSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await authorize()
  const { error } = await supabase.rpc("reject_stock_opname", {
    p_opname_id: parsed.data.opname_id,
    p_reason: parsed.data.reason,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  refresh()
  return { ok: true, data: undefined }
}

export async function recordInventoryWaste(input: WasteInput): Promise<ActionResult<{ total_cost: number }>> {
  const parsed = wasteSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("record_inventory_waste", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  refresh()
  return { ok: true, data: { total_cost: Number((data as { total_cost: number }).total_cost) } }
}

export async function recordOpeningBalance(
  input: OpeningBalanceInput
): Promise<ActionResult<{ document_number: string; total_value: number }>> {
  const parsed = openingBalanceSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("record_opening_balance", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  refresh()
  const r = data as { document_number: string; total_value: number }
  return { ok: true, data: { document_number: r.document_number, total_value: Number(r.total_value ?? 0) } }
}
