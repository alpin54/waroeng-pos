"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  INVENTORY_ITEM_TYPE_LABELS,
  INVENTORY_ITEM_TYPES,
  inventoryItemSchema,
  type InventoryItemInput,
} from "@/lib/validations/inventory-item"
import { createInventoryItem, updateInventoryItem } from "./actions"

export type UnitOption = { id: string; code: string; name: string }

export function ItemFormDialog({
  trigger,
  units,
  item,
}: {
  trigger: React.ReactNode
  units: UnitOption[]
  item?: {
    id: string
    sku: string
    name: string
    type: InventoryItemInput["type"]
    base_unit_id: string
    min_stock_threshold: number
    notes: string | null
    is_active: boolean
  }
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const form = useForm<InventoryItemInput>({
    resolver: zodResolver(inventoryItemSchema),
    defaultValues: {
      sku: item?.sku ?? "",
      name: item?.name ?? "",
      type: item?.type ?? "raw_ingredient",
      base_unit_id: item?.base_unit_id ?? "",
      min_stock_threshold: item?.min_stock_threshold ?? 0,
      notes: item?.notes ?? "",
      is_active: item?.is_active ?? true,
    },
  })

  function onSubmit(values: InventoryItemInput) {
    startTransition(async () => {
      const result = item ? await updateInventoryItem(item.id, values) : await createInventoryItem(values)
      if (result?.error) {
        toast.error("Gagal menyimpan item", { description: result.error })
        return
      }
      toast.success(item ? "Item berhasil diperbarui" : "Item berhasil ditambahkan")
      setOpen(false)
      form.reset()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) form.reset()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item ? "Edit Item Inventory" : "Tambah Item Inventory"}</DialogTitle>
          <DialogDescription>
            Item inventory adalah bahan baku, bagian ayam, kemasan, atau perlengkapan yang dilacak stoknya.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="sku"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>SKU</FormLabel>
                    <FormControl>
                      <Input placeholder="Contoh: BHN-BERAS" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="type"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipe Item</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {INVENTORY_ITEM_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>
                            {INVENTORY_ITEM_TYPE_LABELS[t]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nama Item</FormLabel>
                  <FormControl>
                    <Input placeholder="Contoh: Beras" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="base_unit_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Satuan Dasar</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih satuan" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {units.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.name} ({u.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="min_stock_threshold"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Batas Stok Minimum</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                        onBlur={field.onBlur}
                        name={field.name}
                        ref={field.ref}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Catatan tambahan (opsional)" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Menyimpan..." : "Simpan"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
