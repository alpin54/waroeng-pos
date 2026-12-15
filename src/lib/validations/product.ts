import { z } from "zod"

export const ORDER_TYPE_VALUES = ["dine_in", "takeaway", "delivery"] as const

export const productSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1, "Nama produk wajib diisi").max(120),
  sku: z.string().trim().min(1, "SKU wajib diisi").max(40),
  barcode: z.string().trim().max(60),
  category_id: z.string().uuid("Kategori wajib dipilih"),
  description: z.string().trim().max(500),
  image_url: z.union([z.literal(""), z.string().trim().url("URL gambar tidak valid")]),
  selling_price: z.number({ error: "Harga jual wajib diisi" }).min(0, "Harga jual tidak boleh negatif"),
  is_active: z.boolean(),
  /** When false the product is sold at every outlet at the base price. */
  restrict_outlets: z.boolean(),
  outlets: z.array(
    z.object({
      outlet_id: z.string().uuid(),
      is_available: z.boolean(),
      /** null = use base price */
      selling_price: z.number().min(0, "Harga tidak boleh negatif").nullable(),
    })
  ),
  variants: z
    .array(
      z.object({
        id: z.string().uuid().nullable(),
        name: z.string().trim().min(1, "Nama varian wajib diisi").max(60),
        price_delta: z.number({ error: "Selisih harga wajib diisi" }),
        is_active: z.boolean(),
      })
    )
    .refine((v) => new Set(v.map((x) => x.name.trim().toLowerCase())).size === v.length, "Nama varian tidak boleh sama"),
})

export const recipeSchema = z.object({
  product_id: z.string().uuid(),
  variant_id: z.string().uuid().nullable(),
  items: z
    .array(
      z.object({
        inventory_item_id: z.string().uuid("Bahan wajib dipilih"),
        quantity: z.number({ error: "Takaran wajib diisi" }).positive("Takaran harus lebih dari 0"),
        unit_id: z.string().uuid("Satuan wajib dipilih"),
        applies_to_order_types: z.array(z.enum(ORDER_TYPE_VALUES)).min(1, "Pilih minimal satu tipe pesanan"),
      })
    )
    .refine(
      (items) => new Set(items.map((i) => i.inventory_item_id)).size === items.length,
      "Bahan yang sama tidak boleh diinput lebih dari sekali"
    ),
})

export type ProductInput = z.infer<typeof productSchema>
export type RecipeInput = z.infer<typeof recipeSchema>
