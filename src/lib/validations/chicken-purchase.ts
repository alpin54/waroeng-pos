import { z } from "zod"

export const chickenPurchaseSchema = z.object({
  purchase_date: z.string().min(1, "Tanggal pembelian wajib diisi"),
  supplier_id: z.string().min(1, "Supplier wajib dipilih"),
  receiving_location_id: z.string().min(1, "Lokasi penerimaan wajib dipilih"),
  total_weight_kg: z.number().positive("Total berat harus lebih dari 0"),
  total_chickens: z.number().int().positive("Jumlah ayam harus lebih dari 0"),
  pricing_method: z.enum(["per_kg", "per_chicken", "manual_total"]),
  purchase_price: z.number().min(0),
  additional_costs: z.number().min(0),
  discount: z.number().min(0),
  paid_amount: z.number().min(0, "Jumlah dibayar tidak boleh negatif"),
  payment_method: z.enum(["cash", "bank_transfer", "qris", "debit", "other"]),
  payment_reference: z.string().trim().max(100),
  notes: z.string().nullable(),
})
export type ChickenPurchaseInput = z.infer<typeof chickenPurchaseSchema>
