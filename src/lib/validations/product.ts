import { z } from "zod"

export const productSchema = z.object({
  name: z.string().min(1, "Nama produk wajib diisi"),
  sku: z.string().min(1, "SKU wajib diisi"),
  barcode: z.string().nullable(),
  category_id: z.string().min(1, "Kategori wajib dipilih"),
  description: z.string().nullable(),
  image_url: z.string().nullable(),
  base_selling_price: z.number().positive("Harga jual harus lebih dari 0"),
  active: z.boolean(),
})

export const productVariantSchema = z.object({
  product_id: z.string().min(1, "Produk wajib dipilih"),
  name: z.string().min(1, "Nama varian wajib diisi"),
  sku: z.string().nullable(),
  inventory_item_id: z.string().nullable(),
})

export const productRecipeItemSchema = z.object({
  inventory_item_id: z.string().min(1, "Item wajib dipilih"),
  quantity: z.number().positive("Kuantitas harus lebih dari 0"),
  unit_id: z.string().min(1, "Satuan wajib dipilih"),
  applies_to_order_types: z.array(z.enum(["dine_in", "takeaway", "delivery"])).min(1),
})

export type ProductInput = z.infer<typeof productSchema>
export type ProductVariantInput = z.infer<typeof productVariantSchema>
export type ProductRecipeItemInput = z.infer<typeof productRecipeItemSchema>
