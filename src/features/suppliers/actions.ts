"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { supplierSchema, type SupplierInput } from "@/lib/validations/master-data"

export async function createSupplier(input: SupplierInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = supplierSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("suppliers").insert(parsed.data)

  if (error) {
    return { error: error.message }
  }

  revalidatePath("/purchases/suppliers")
  return { success: true }
}

export async function updateSupplier(id: string, input: SupplierInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = supplierSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("suppliers").update(parsed.data).eq("id", id)

  if (error) {
    return { error: error.message }
  }

  revalidatePath("/purchases/suppliers")
  return { success: true }
}

export async function toggleSupplierActive(id: string, isActive: boolean) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { error } = await supabase.from("suppliers").update({ is_active: isActive }).eq("id", id)

  if (error) {
    return { error: error.message }
  }

  revalidatePath("/purchases/suppliers")
  return { success: true }
}
