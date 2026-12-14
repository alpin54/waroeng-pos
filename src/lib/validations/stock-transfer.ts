import { z } from "zod"

export const stockTransferItemSchema = z.object({
  inventory_item_id: z.string().min(1, "Item wajib dipilih"),
  quantity: z.number().positive("Kuantitas harus lebih dari 0"),
})

export const stockTransferSchema = z.object({
  transfer_date: z.string().min(1, "Tanggal transfer wajib diisi"),
  source_location_id: z.string().min(1, "Lokasi sumber wajib dipilih"),
  destination_location_id: z.string().min(1, "Lokasi tujuan wajib dipilih"),
  items: z.array(stockTransferItemSchema).min(1, "Minimal 1 item harus ditambahkan"),
  notes: z.string().nullable(),
})

export const stockTransferReceiveSchema = z.object({
  received_items: z.record(
    z.string(),
    z.object({
      quantity: z.number().nonnegative(),
      notes: z.string().nullable(),
    })
  ),
  notes: z.string().nullable(),
})

export type StockTransferItemInput = z.infer<typeof stockTransferItemSchema>
export type StockTransferInput = z.infer<typeof stockTransferSchema>
export type StockTransferReceiveInput = z.infer<typeof stockTransferReceiveSchema>
