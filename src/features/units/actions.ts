"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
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

  if (error) return { error: error.message }

  revalidatePath("/products/units")
  return { success: true }
}

export async function createUnitConversion(fromUnitId: string, toUnitId: string, factor: number) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  if (fromUnitId === toUnitId) {
    return { error: "Satuan asal dan tujuan tidak boleh sama" }
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from("unit_conversions")
    .upsert({ from_unit_id: fromUnitId, to_unit_id: toUnitId, factor }, { onConflict: "from_unit_id,to_unit_id" })

  if (error) return { error: error.message }

  revalidatePath("/products/units")
  return { success: true }
}
