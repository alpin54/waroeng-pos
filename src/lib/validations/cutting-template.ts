import { z } from "zod"

export const cuttingTemplateItemSchema = z.object({
  inventory_item_id: z.string().min(1),
  default_quantity_per_chicken: z.number().min(0),
  cost_allocation_weight: z.number().min(0),
})

export const cuttingTemplateSchema = z.object({
  name: z.string().min(1, "Nama template wajib diisi"),
  items: z.array(cuttingTemplateItemSchema).min(1, "Minimal 1 bagian ayam"),
})
export type CuttingTemplateInput = z.infer<typeof cuttingTemplateSchema>
