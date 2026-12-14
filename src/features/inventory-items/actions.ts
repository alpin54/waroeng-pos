"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { inventoryItemSchema, type InventoryItemInput } from "@/lib/validations/inventory-item"

export async function createInventoryItem(input: InventoryItemInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = inventoryItemSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("inventory_items").insert(parsed.data)

  if (error) {
    return { error: error.code === "23505" ? "SKU sudah digunakan" : error.message }
  }

  revalidatePath("/products/ingredients")
  return { success: true }
}

export async function updateInventoryItem(id: string, input: InventoryItemInput) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const parsed = inventoryItemSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("inventory_items").update(parsed.data).eq("id", id)

  if (error) {
    return { error: error.code === "23505" ? "SKU sudah digunakan" : error.message }
  }

  revalidatePath("/products/ingredients")
  return { success: true }
}

export async function toggleInventoryItemActive(id: string, isActive: boolean) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { error } = await supabase.from("inventory_items").update({ is_active: isActive }).eq("id", id)

  if (error) return { error: error.message }

  revalidatePath("/products/ingredients")
  return { success: true }
}
