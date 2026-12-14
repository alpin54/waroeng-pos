"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function updateCuttingTemplateItem(
  templateId: string,
  inventoryItemId: string,
  defaultQuantityPerChicken: number,
  costAllocationWeight: number
) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  if (defaultQuantityPerChicken < 0 || costAllocationWeight < 0) {
    return { error: "Nilai tidak boleh negatif" }
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from("chicken_cutting_template_items")
    .upsert(
      {
        template_id: templateId,
        inventory_item_id: inventoryItemId,
        default_quantity_per_chicken: defaultQuantityPerChicken,
        cost_allocation_weight: costAllocationWeight,
      },
      { onConflict: "template_id,inventory_item_id" }
    )

  if (error) return { error: error.message }

  revalidatePath("/purchases/chicken")
  return { success: true }
}

export async function addCuttingTemplatePart(
  templateId: string,
  inventoryItemId: string,
  defaultQuantityPerChicken: number,
  costAllocationWeight: number
) {
  return updateCuttingTemplateItem(templateId, inventoryItemId, defaultQuantityPerChicken, costAllocationWeight)
}

export async function toggleCuttingTemplateItemActive(id: string, isActive: boolean) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { error } = await supabase.from("chicken_cutting_template_items").update({ is_active: isActive }).eq("id", id)

  if (error) return { error: error.message }

  revalidatePath("/purchases/chicken")
  return { success: true }
}
