import { z } from "zod"

import { WASTE_REASONS } from "@/features/inventory/types"

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid")

export const opnameSchema = z.object({
  idempotency_key: z.string().uuid(),
  location_id: z.string().uuid("Pilih lokasi"),
  opname_date: date,
  notes: z.string().trim().max(500),
  items: z
    .array(
      z.object({
        inventory_item_id: z.string().uuid(),
        actual_quantity: z.number().min(0, "Jumlah fisik tidak boleh negatif").max(99999999),
        reason: z.string().trim().max(300),
      })
    )
    .min(1, "Isi jumlah fisik minimal satu item")
    .max(500, "Terlalu banyak item dalam satu stok opname"),
})
export type OpnameInput = z.infer<typeof opnameSchema>

export const opnameRejectSchema = z.object({
  opname_id: z.string().uuid(),
  reason: z.string().trim().min(3, "Alasan penolakan minimal 3 karakter").max(300),
})

export const wasteSchema = z
  .object({
    idempotency_key: z.string().uuid(),
    location_id: z.string().uuid("Pilih lokasi"),
    inventory_item_id: z.string().uuid("Pilih item"),
    quantity: z.number().positive("Jumlah harus lebih dari 0").max(99999999),
    reason: z.enum(WASTE_REASONS, { message: "Pilih alasan" }),
    notes: z.string().trim().max(300),
  })
  .refine((v) => v.reason !== "lainnya" || v.notes.length > 0, {
    message: "Keterangan wajib diisi untuk alasan Lainnya",
    path: ["notes"],
  })
export type WasteInput = z.infer<typeof wasteSchema>

export const openingBalanceSchema = z.object({
  idempotency_key: z.string().uuid(),
  location_id: z.string().uuid("Pilih lokasi"),
  notes: z.string().trim().max(500),
  items: z
    .array(
      z.object({
        inventory_item_id: z.string().uuid(),
        quantity: z.number().positive("Jumlah harus lebih dari 0").max(99999999),
        unit_cost: z.number().positive("Harga pokok per satuan wajib diisi").max(999999999),
      })
    )
    .min(1, "Isi minimal satu item saldo awal")
    .max(500, "Terlalu banyak item dalam satu saldo awal")
    .refine((items) => new Set(items.map((i) => i.inventory_item_id)).size === items.length, "Item tidak boleh dobel"),
})
export type OpeningBalanceInput = z.infer<typeof openingBalanceSchema>
