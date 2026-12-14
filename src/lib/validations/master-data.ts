import { z } from "zod"

export const supplierSchema = z.object({
  name: z.string().min(1, "Nama supplier wajib diisi"),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  notes: z.string().nullable(),
  is_active: z.boolean(),
})
export type SupplierInput = z.infer<typeof supplierSchema>

export const categorySchema = z.object({
  name: z.string().min(1, "Nama kategori wajib diisi"),
  description: z.string().nullable(),
  sort_order: z.coerce.number().int(),
  is_active: z.boolean(),
})
export type CategoryInput = z.infer<typeof categorySchema>

export const unitSchema = z.object({
  code: z.string().min(1, "Kode satuan wajib diisi").max(10),
  name: z.string().min(1, "Nama satuan wajib diisi"),
  is_base_unit: z.boolean(),
})
export type UnitInput = z.infer<typeof unitSchema>

export const outletSchema = z.object({
  code: z.string().min(1, "Kode outlet wajib diisi"),
  name: z.string().min(1, "Nama outlet wajib diisi"),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  operating_hours: z.string().nullable(),
  receipt_footer_message: z.string().nullable(),
  is_active: z.boolean(),
})
export type OutletInput = z.infer<typeof outletSchema>
