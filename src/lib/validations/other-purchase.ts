import { z } from "zod"

export const otherPurchaseItemSchema = z.object({
  inventory_item_id: z.string().uuid("Item wajib dipilih"),
  quantity: z.number({ error: "Kuantitas wajib diisi" }).positive("Kuantitas harus lebih dari 0"),
  unit_id: z.string().uuid("Satuan wajib dipilih"),
  unit_price: z.number({ error: "Harga wajib diisi" }).min(0, "Harga tidak boleh negatif"),
  discount: z.number().min(0, "Diskon tidak boleh negatif"),
})

export const otherPurchaseSchema = z
  .object({
    invoice_number: z.string().trim().max(50),
    purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal pembelian wajib diisi"),
    supplier_id: z.string().uuid("Supplier wajib dipilih"),
    receiving_location_id: z.string().uuid("Lokasi penerimaan wajib dipilih"),
    items: z.array(otherPurchaseItemSchema).min(1, "Minimal 1 item harus ditambahkan"),
    additional_costs: z.number().min(0, "Tidak boleh negatif"),
    discount: z.number().min(0, "Tidak boleh negatif"),
    payment_method: z.enum(["cash", "qris", "bank_transfer", "debit", "other"]),
    paid_amount: z.number().min(0, "Tidak boleh negatif"),
    payment_reference: z.string().trim().max(100),
    notes: z.string().max(500),
  })
  .superRefine((v, ctx) => {
    v.items.forEach((item, index) => {
      if (item.discount > item.quantity * item.unit_price) {
        ctx.addIssue({ code: "custom", message: "Diskon melebihi nilai item", path: ["items", index, "discount"] })
      }
    })
    const total = purchaseTotals(v).total
    if (v.discount > total + v.discount) {
      ctx.addIssue({ code: "custom", message: "Diskon melebihi total", path: ["discount"] })
    }
    if (v.paid_amount > total) {
      ctx.addIssue({ code: "custom", message: "Jumlah dibayar melebihi total", path: ["paid_amount"] })
    }
  })

export function purchaseTotals(v: {
  items: { quantity: number; unit_price: number; discount: number }[]
  additional_costs: number
  discount: number
}) {
  const n = (x: number) => (Number.isFinite(x) ? x : 0)
  const subtotal = v.items.reduce(
    (sum, i) => sum + Math.round(n(i.quantity) * n(i.unit_price) * 100) / 100 - n(i.discount),
    0
  )
  return { subtotal, total: subtotal + n(v.additional_costs) - n(v.discount) }
}

export type OtherPurchaseItemInput = z.infer<typeof otherPurchaseItemSchema>
export type OtherPurchaseInput = z.infer<typeof otherPurchaseSchema>
