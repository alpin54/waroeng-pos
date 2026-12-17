import { z } from "zod"

const optional = (max: number) => z.string().trim().max(max)

export const outletFormSchema = z.object({
  id: z.string().uuid().nullable(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, "Kode 2–12 karakter: huruf, angka, atau tanda hubung"),
  name: z.string().trim().min(2, "Nama outlet minimal 2 karakter").max(100),
  address: optional(300),
  phone: optional(30),
  operating_hours: optional(100),
  receipt_footer_message: optional(200),
  is_central_warehouse: z.boolean(),
  is_active: z.boolean(),
})
export type OutletFormInput = z.infer<typeof outletFormSchema>

export const ROLES = ["owner", "admin", "cashier"] as const

const userBase = {
  full_name: z.string().trim().min(2, "Nama minimal 2 karakter").max(100),
  phone: optional(30),
  role: z.enum(ROLES, { message: "Pilih peran" }),
  outlet_ids: z.array(z.string().uuid()).max(50),
}

const password = z
  .string()
  .min(8, "Kata sandi minimal 8 karakter")
  .max(72, "Kata sandi maksimal 72 karakter")

export const createUserSchema = z
  .object({
    ...userBase,
    email: z.string().trim().toLowerCase().email("Email tidak valid").max(200),
    password,
  })
  .refine((v) => v.role !== "cashier" || v.outlet_ids.length > 0, {
    message: "Kasir wajib ditugaskan ke minimal satu outlet",
    path: ["outlet_ids"],
  })
export type CreateUserInput = z.infer<typeof createUserSchema>

export const updateUserSchema = z
  .object({ ...userBase, id: z.string().uuid(), is_active: z.boolean() })
  .refine((v) => v.role !== "cashier" || v.outlet_ids.length > 0, {
    message: "Kasir wajib ditugaskan ke minimal satu outlet",
    path: ["outlet_ids"],
  })
export type UpdateUserInput = z.infer<typeof updateUserSchema>

export const resetPasswordSchema = z.object({ id: z.string().uuid(), password })

// Percentages with at most 2 decimals, as update_app_settings requires.
const percent = (max: number, message: string) =>
  z
    .number()
    .min(0, message)
    .max(max, message)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Maksimal 2 angka desimal")

export const appSettingsSchema = z.object({
  "business.name": z.string().trim().min(2, "Nama usaha 2–80 karakter").max(80, "Nama usaha 2–80 karakter"),
  "pos.require_open_shift": z.boolean(),
  "pos.max_held_orders": z.number().int("Harus bilangan bulat").min(1, "Minimal 1").max(200, "Maksimal 200"),
  "pos.service_charge_percent": percent(20, "Service charge 0–20%"),
  "pos.tax_percent": percent(15, "Pajak 0–15%"),
  "pos.cashier_max_discount_percent": percent(100, "Batas diskon 0–100%"),
})
export type AppSettingsInput = z.infer<typeof appSettingsSchema>

export const PAYMENT_TYPES = ["cash", "qris", "bank_transfer", "debit", "other"] as const

export const paymentMethodSchema = z.object({
  id: z.string().uuid().nullable(),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{2,30}$/, "Kode 2–30 karakter: huruf kecil, angka, atau garis bawah"),
  name: z.string().trim().min(2, "Nama 2–40 karakter").max(40, "Nama 2–40 karakter"),
  type: z.enum(PAYMENT_TYPES, { message: "Pilih jenis" }),
  is_active: z.boolean(),
  sort_order: z.number().int().min(0).max(999),
})
export type PaymentMethodInput = z.infer<typeof paymentMethodSchema>
