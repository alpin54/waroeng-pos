"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { categorySchema, type CategoryInput } from "@/lib/validations/master-data"

export async function createCategory(input: CategoryInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = categorySchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("categories").insert(parsed.data)

  if (error) return { error: error.message }

  revalidatePath("/products/categories")
  return { success: true }
}

export async function updateCategory(id: string, input: CategoryInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = categorySchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("categories").update(parsed.data).eq("id", id)

  if (error) return { error: error.message }

  revalidatePath("/products/categories")
  return { success: true }
}

export async function toggleCategoryActive(id: string, isActive: boolean) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { error } = await supabase.from("categories").update({ is_active: isActive }).eq("id", id)

  if (error) return { error: error.message }

  revalidatePath("/products/categories")
  return { success: true }
}
