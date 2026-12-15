"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { ArrowRight, Plus, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"

import { SearchableSelect } from "@/components/shared/searchable-select"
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { formatQuantity, todayInJakarta } from "@/lib/utils/format"
import { stockTransferSchema, type StockTransferInput } from "@/lib/validations/stock-transfer"
import { createStockTransfer } from "./actions"
import type { LocationOption, StockMap, TransferableItem } from "./types"

function emptyValues(): StockTransferInput {
  return {
    transfer_date: todayInJakarta(),
    source_location_id: "",
    destination_location_id: "",
    items: [{ inventory_item_id: "", quantity: 0 }],
    notes: "",
    dispatch: true,
  }
}

export function StockTransferFormDialog({
  locations,
  items,
  stock,
}: {
  locations: LocationOption[]
  items: TransferableItem[]
  stock: StockMap
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const form = useForm<StockTransferInput>({
    resolver: zodResolver(stockTransferSchema),
    defaultValues: emptyValues(),
  })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" })

  const sourceId = useWatch({ control: form.control, name: "source_location_id" })
  const lines = useWatch({ control: form.control, name: "items" })

  const available = (itemId: string) => (sourceId && itemId ? (stock[`${sourceId}:${itemId}`] ?? 0) : null)
  const itemById = new Map(items.map((i) => [i.id, i]))

  const itemOptions = items.map((item) => {
    const qty = available(item.id)
    return {
      value: item.id,
      label: item.name,
      description: qty === null ? item.sku : `${item.sku} · Stok sumber: ${formatQuantity(qty, item.unit)}`,
    }
  })

  const overStock = lines.some((line) => {
    const qty = available(line.inventory_item_id)
    return qty !== null && line.quantity > qty
  })

  function submit(dispatch: boolean) {
    form.setValue("dispatch", dispatch)
    void form.handleSubmit((values) => {
      startTransition(async () => {
        const result = await createStockTransfer(values)
        if (!result.ok) {
          toast.error("Transfer gagal disimpan", { description: result.error })
          return
        }
        toast.success(
          result.data.status === "in_transit"
            ? `Transfer ${result.data.transfer_number} dikirim`
            : `Draft ${result.data.transfer_number} disimpan`,
          {
            description:
              result.data.status === "in_transit"
                ? "Stok sumber sudah dikurangi. Konfirmasi penerimaan di lokasi tujuan."
                : "Stok belum berpindah sampai transfer dikirim.",
          }
        )
        setOpen(false)
        form.reset(emptyValues())
      })
    })()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isPending) return
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" />
          Buat Transfer
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Buat Transfer Stok</DialogTitle>
          <DialogDescription>
            Pindahkan stok antar gudang dan outlet. Nilai persediaan ikut berpindah dengan HPP rata-rata lokasi sumber.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={(e) => e.preventDefault()} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto_1fr]">
              <FormField
                control={form.control}
                name="source_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Dari</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Lokasi sumber" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {locations.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            {l.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <ArrowRight className="mt-8 hidden size-4 text-muted-foreground sm:block" aria-hidden />
              <FormField
                control={form.control}
                name="destination_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ke</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Lokasi tujuan" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {locations.map((l) => (
                          <SelectItem key={l.id} value={l.id} disabled={l.id === sourceId}>
                            {l.name}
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
              name="transfer_date"
              render={({ field }) => (
                <FormItem className="sm:max-w-56">
                  <FormLabel>Tanggal Transfer</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Item</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ inventory_item_id: "", quantity: 0 })}
                >
                  <Plus className="size-4" />
                  Tambah Item
                </Button>
              </div>

              <div className="divide-y rounded-lg border">
                {fields.map((field, index) => {
                  const line = lines[index]
                  const item = line ? itemById.get(line.inventory_item_id) : undefined
                  const qtyAvailable = line ? available(line.inventory_item_id) : null
                  const exceeds = qtyAvailable !== null && (line?.quantity ?? 0) > qtyAvailable

                  return (
                    <div key={field.id} className="grid gap-3 p-3 sm:grid-cols-[1fr_10rem_auto] sm:items-start">
                      <FormField
                        control={form.control}
                        name={`items.${index}.inventory_item_id`}
                        render={({ field: f, fieldState }) => (
                          <FormItem>
                            <FormControl>
                              <SearchableSelect
                                value={f.value}
                                onChange={f.onChange}
                                options={itemOptions.map((o) => ({
                                  ...o,
                                  disabled:
                                    o.value !== f.value && lines.some((l) => l.inventory_item_id === o.value),
                                }))}
                                placeholder="Pilih item inventory"
                                searchPlaceholder="Cari nama atau SKU..."
                                aria-invalid={!!fieldState.error}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`items.${index}.quantity`}
                        render={({ field: f }) => (
                          <FormItem>
                            <div className="relative">
                              <FormControl>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step="any"
                                  className="pr-12 text-right"
                                  aria-label="Kuantitas"
                                  value={Number.isNaN(f.value) || f.value === 0 ? "" : f.value}
                                  onChange={(e) => f.onChange(e.target.value === "" ? 0 : e.target.valueAsNumber)}
                                  aria-invalid={exceeds}
                                />
                              </FormControl>
                              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                                {item?.unit ?? ""}
                              </span>
                            </div>
                            {qtyAvailable !== null && line?.inventory_item_id ? (
                              <p className={exceeds ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                                Tersedia {formatQuantity(qtyAvailable, item?.unit)}
                              </p>
                            ) : null}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Hapus item"
                        disabled={fields.length === 1}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )
                })}
              </div>
              {form.formState.errors.items?.root?.message || form.formState.errors.items?.message ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.items?.root?.message ?? form.formState.errors.items?.message}
                </p>
              ) : null}
            </div>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan</FormLabel>
                  <FormControl>
                    <Textarea rows={2} placeholder="Opsional, misal: nama kurir" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter className="gap-2 sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={isPending}>
                Batal
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="outline" disabled={isPending} onClick={() => submit(false)}>
                  Simpan Draft
                </Button>
                <Button type="button" disabled={isPending || overStock} onClick={() => submit(true)}>
                  {isPending ? "Memproses..." : "Simpan & Kirim"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
