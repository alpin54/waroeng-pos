import { z } from "zod"

export const otherPurchaseItemSchema = z.object({
  inventory_item_id: z.string().min(1, "Item wajib dipilih"),
  quantity: z.number().positive("Kuantitas harus lebih dari 0"),
  unit_id: z.string().min(1, "Satuan wajib dipilih"),
  unit_price: z.number().min(0, "Harga satuan tidak boleh negatif"),
  discount: z.number().min(0),
  notes: z.string().nullable(),
})

export const otherPurchaseSchema = z.object({
  purchase_date: z.string().min(1, "Tanggal pembelian wajib diisi"),
  supplier_id: z.string().min(1, "Supplier wajib dipilih"),
  receiving_location_id: z.string().min(1, "Lokasi penerimaan wajib dipilih"),
  items: z.array(otherPurchaseItemSchema).min(1, "Minimal 1 item harus ditambahkan"),
  payment_status: z.enum(["unpaid", "partial", "paid"]),
  notes: z.string().nullable(),
})

export type OtherPurchaseItemInput = z.infer<typeof otherPurchaseItemSchema>
export type OtherPurchaseInput = z.infer<typeof otherPurchaseSchema>
