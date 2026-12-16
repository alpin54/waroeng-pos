import { z } from "zod"

export const EXPENSE_PAYMENT_METHODS = ["cash", "bank_transfer", "qris", "debit", "other"] as const

/** "central" = expense of the business as a whole (no outlet). */
export const CENTRAL = "central"

export const expenseSchema = z.object({
  idempotency_key: z.string().uuid(),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid"),
  location: z.string().min(1, "Pilih lokasi"),
  category_id: z.string().uuid("Pilih kategori"),
  description: z.string().trim().min(3, "Deskripsi minimal 3 karakter").max(200),
  amount: z
    .number({ error: "Isi jumlah" })
    .positive("Jumlah harus lebih dari 0")
    .max(999_999_999_999, "Jumlah terlalu besar"),
  payment_method: z.enum(EXPENSE_PAYMENT_METHODS),
  reference_number: z.string().trim().max(100),
  notes: z.string().trim().max(500),
})

export type ExpenseInput = z.infer<typeof expenseSchema>

export const expenseDetailsSchema = expenseSchema.pick({
  category_id: true,
  description: true,
  reference_number: true,
  notes: true,
})

export type ExpenseDetailsInput = z.infer<typeof expenseDetailsSchema>

export const expenseCategorySchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(60),
  is_active: z.boolean(),
})

export type ExpenseCategoryInput = z.infer<typeof expenseCategorySchema>
