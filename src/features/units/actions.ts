"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { unitSchema, type UnitInput } from "@/lib/validations/master-data"

export async function createUnit(input: UnitInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = unitSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("units").insert(parsed.data)

  if (error) return { error: toUserMessage(error) }

  revalidatePath("/products/units")
  return { success: true }
}

const conversionSchema = z.object({
  id: z.string().uuid().nullable(),
  from_unit_id: z.string().uuid("Pilih satuan asal"),
  to_unit_id: z.string().uuid("Pilih satuan tujuan"),
  factor: z.number().positive("Faktor harus lebih dari 0").max(1000000),
  inventory_item_id: z.string().uuid().nullable(),
})
export type UnitConversionInput = z.infer<typeof conversionSchema>

export async function saveUnitConversion(input: UnitConversionInput): Promise<ActionResult> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const parsed = conversionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  if (parsed.data.from_unit_id === parsed.data.to_unit_id) {
    return { ok: false, error: "Satuan asal dan tujuan tidak boleh sama" }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("save_unit_conversion", { p_payload: parsed.data })
  if (error) return { ok: false, error: toUserMessage(error) }
  revalidatePath("/products/units")
  return { ok: true, data: undefined }
}

export async function deleteUnitConversion(id: string): Promise<ActionResult> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Data tidak valid" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("delete_unit_conversion", { p_id: id })
  if (error) return { ok: false, error: toUserMessage(error) }
  revalidatePath("/products/units")
  return { ok: true, data: undefined }
}
