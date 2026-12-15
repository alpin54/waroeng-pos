import { z } from "zod"

const uuid = (message: string) => z.string().uuid(message)

export const stockTransferItemSchema = z.object({
  inventory_item_id: uuid("Item wajib dipilih"),
  quantity: z.number({ error: "Kuantitas wajib diisi" }).positive("Kuantitas harus lebih dari 0"),
})

export const stockTransferSchema = z
  .object({
    transfer_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal transfer wajib diisi"),
    source_location_id: uuid("Lokasi sumber wajib dipilih"),
    destination_location_id: uuid("Lokasi tujuan wajib dipilih"),
    items: z.array(stockTransferItemSchema).min(1, "Minimal 1 item harus ditambahkan"),
    notes: z.string().max(500, "Catatan maksimal 500 karakter"),
    dispatch: z.boolean(),
  })
  .refine((v) => v.source_location_id !== v.destination_location_id, {
    message: "Lokasi sumber dan tujuan tidak boleh sama",
    path: ["destination_location_id"],
  })
  .refine((v) => new Set(v.items.map((i) => i.inventory_item_id)).size === v.items.length, {
    message: "Item yang sama tidak boleh diinput lebih dari sekali",
    path: ["items"],
  })

export const stockTransferReceiveSchema = z.object({
  transfer_id: uuid("Transfer tidak valid"),
  notes: z.string().max(500, "Catatan maksimal 500 karakter"),
  items: z
    .array(
      z.object({
        transfer_item_id: uuid("Item tidak valid"),
        quantity_sent: z.number(),
        quantity_received: z.number({ error: "Jumlah diterima wajib diisi" }).min(0, "Tidak boleh negatif"),
        notes: z.string().max(200),
      })
    )
    .min(1)
    .superRefine((items, ctx) => {
      items.forEach((item, index) => {
        if (item.quantity_received > item.quantity_sent) {
          ctx.addIssue({
            code: "custom",
            message: "Melebihi jumlah dikirim",
            path: [index, "quantity_received"],
          })
        }
      })
    }),
})

export const stockTransferCancelSchema = z.object({
  transfer_id: uuid("Transfer tidak valid"),
  reason: z.string().trim().min(3, "Alasan pembatalan wajib diisi").max(300),
})

export type StockTransferItemInput = z.infer<typeof stockTransferItemSchema>
export type StockTransferInput = z.infer<typeof stockTransferSchema>
export type StockTransferReceiveInput = z.infer<typeof stockTransferReceiveSchema>
export type StockTransferCancelInput = z.infer<typeof stockTransferCancelSchema>
