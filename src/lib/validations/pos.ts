import { z } from "zod"

export const ORDER_TYPES = ["dine_in", "takeaway", "delivery"] as const
export const PAYMENT_TYPES = ["cash", "qris", "bank_transfer", "debit", "other"] as const

export const checkoutSchema = z
  .object({
    outlet_id: z.string().uuid(),
    shift_id: z.string().uuid().nullable(),
    idempotency_key: z.string().uuid(),
    order_type: z.enum(ORDER_TYPES),
    table_number: z.string().trim().max(20),
    order_notes: z.string().trim().max(300),
    discount: z.number().int().min(0, "Diskon tidak boleh negatif"),
    payment_type: z.enum(PAYMENT_TYPES),
    payment_reference: z.string().trim().max(100),
    amount: z.number().positive("Total tagihan tidak valid"),
    cash_received: z.number().nullable(),
    items: z
      .array(
        z.object({
          product_id: z.string().uuid(),
          variant_id: z.string().uuid().nullable(),
          quantity: z.number().int().positive().max(999),
          notes: z.string().trim().max(200),
        })
      )
      .min(1, "Keranjang masih kosong")
      .max(100),
  })
  .refine((v) => v.payment_type !== "cash" || (v.cash_received !== null && v.cash_received >= v.amount), {
    message: "Uang tunai yang diterima kurang dari total tagihan",
    path: ["cash_received"],
  })

export type CheckoutInput = z.infer<typeof checkoutSchema>

export const holdOrderSchema = z.object({
  id: z.string().uuid(),
  outlet_id: z.string().uuid(),
  order_type: z.enum(ORDER_TYPES),
  table_number: z.string().trim().max(20),
  label: z.string().trim().max(60, "Nama/keterangan maksimal 60 karakter"),
  order_notes: z.string().trim().max(300),
  discount: z.number().int().min(0, "Diskon tidak boleh negatif"),
  lines: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        variant_id: z.string().uuid().nullable(),
        quantity: z.number().int().positive().max(999),
        notes: z.string().trim().max(200),
      })
    )
    .min(1, "Pesanan masih kosong")
    .max(100),
})

export type HoldOrderInput = z.infer<typeof holdOrderSchema>
