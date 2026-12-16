"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { assertOutletAccess, assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import {
  CENTRAL,
  expenseCategorySchema,
  expenseDetailsSchema,
  expenseSchema,
  type ExpenseCategoryInput,
  type ExpenseDetailsInput,
  type ExpenseInput,
} from "@/lib/validations/expense"

const idSchema = z.string().uuid()

function revalidateExpenses() {
  revalidatePath("/expenses")
  revalidatePath("/dashboard")
}

async function managerSession() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return session
}

export async function createExpense(input: ExpenseInput): Promise<ActionResult<{ id: string }>> {
  const session = await managerSession()
  const parsed = expenseSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  const { location, ...data } = parsed.data
  const outletId = location === CENTRAL ? null : location
  if (outletId) {
    if (!idSchema.safeParse(outletId).success) return { ok: false, error: "Lokasi tidak valid" }
    try {
      assertOutletAccess(session, outletId)
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  const supabase = await createClient()
  const { data: result, error } = await supabase.rpc("create_expense", {
    p_payload: { ...data, outlet_id: outletId },
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateExpenses()
  return { ok: true, data: { id: (result as { expense_id: string }).expense_id } }
}

export async function updateExpenseDetails(id: string, input: ExpenseDetailsInput): Promise<ActionResult<null>> {
  await managerSession()
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Pengeluaran tidak valid" }
  const parsed = expenseDetailsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("update_expense_details", { p_id: id, p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateExpenses()
  return { ok: true, data: null }
}

export async function voidExpense(id: string, reason: string): Promise<ActionResult<null>> {
  await managerSession()
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Pengeluaran tidak valid" }
  const trimmed = reason.trim()
  if (trimmed.length < 3) return { ok: false, error: "Isi alasan pembatalan (minimal 3 karakter)" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("void_expense", { p_id: id, p_reason: trimmed.slice(0, 300) })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateExpenses()
  return { ok: true, data: null }
}

export async function saveExpenseCategory(input: ExpenseCategoryInput): Promise<ActionResult<null>> {
  await managerSession()
  const parsed = expenseCategorySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  const { id, name, is_active } = parsed.data

  const supabase = await createClient()
  const { error } = id
    ? await supabase.from("expense_categories").update({ name, is_active }).eq("id", id)
    : await supabase.from("expense_categories").insert({ name, is_active })
  if (error) {
    if (error.code === "23505") return { ok: false, error: "Nama kategori sudah dipakai" }
    return { ok: false, error: toUserMessage(error) }
  }

  revalidateExpenses()
  return { ok: true, data: null }
}
