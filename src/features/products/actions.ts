"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { productSchema, recipeSchema, type ProductInput, type RecipeInput } from "@/lib/validations/product"

async function authorize() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return createClient()
}

function revalidateProducts() {
  revalidatePath("/products")
  revalidatePath("/products/recipes")
  revalidatePath("/pos")
}

export async function saveProduct(input: ProductInput): Promise<ActionResult<{ product_id: string }>> {
  const parsed = productSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data produk tidak valid" }
  }
  const { restrict_outlets, outlets, ...product } = parsed.data

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("save_product", {
    p_payload: { ...product, outlets: restrict_outlets ? outlets : [] },
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateProducts()
  return { ok: true, data: data as { product_id: string } }
}

export async function saveRecipe(input: RecipeInput): Promise<ActionResult<{ items: number }>> {
  const parsed = recipeSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data resep tidak valid" }
  }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("save_product_recipe", {
    p_product_id: parsed.data.product_id,
    p_variant_id: parsed.data.variant_id,
    p_items: parsed.data.items,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidateProducts()
  return { ok: true, data: { items: Number((data as { items: number }).items) } }
}
