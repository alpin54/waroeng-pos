import { z } from "zod"

export const INVENTORY_ITEM_TYPES = [
  "whole_chicken",
  "chicken_part",
  "raw_ingredient",
  "beverage",
  "packaging",
  "finished_product",
  "operational_supply",
] as const

export const INVENTORY_ITEM_TYPE_LABELS: Record<(typeof INVENTORY_ITEM_TYPES)[number], string> = {
  whole_chicken: "Ayam Utuh",
  chicken_part: "Bagian Ayam",
  raw_ingredient: "Bahan Baku",
  beverage: "Minuman",
  packaging: "Kemasan",
  finished_product: "Produk Jadi",
  operational_supply: "Perlengkapan Operasional",
}

export const inventoryItemSchema = z.object({
  sku: z.string().min(1, "SKU wajib diisi"),
  name: z.string().min(1, "Nama item wajib diisi"),
  type: z.enum(INVENTORY_ITEM_TYPES),
  base_unit_id: z.string().min(1, "Satuan dasar wajib dipilih"),
  min_stock_threshold: z.number().min(0),
  notes: z.string().nullable(),
  is_active: z.boolean(),
})
export type InventoryItemInput = z.infer<typeof inventoryItemSchema>
