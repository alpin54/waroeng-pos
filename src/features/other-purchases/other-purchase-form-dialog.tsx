"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { Plus, Trash2 } from "lucide-react"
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
import { formatCurrency, todayInJakarta } from "@/lib/utils/format"
import { otherPurchaseSchema, purchaseTotals, type OtherPurchaseInput } from "@/lib/validations/other-purchase"
import { recordOtherPurchase } from "./actions"

export type PurchaseFormData = {
  suppliers: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  items: { id: string; name: string; sku: string; base_unit_id: string }[]
  units: { id: string; code: string; name: string }[]
  conversions: { from_unit_id: string; to_unit_id: string }[]
}

const PAYMENT_METHODS = [
  { value: "cash", label: "Tunai" },
  { value: "bank_transfer", label: "Transfer Bank" },
  { value: "qris", label: "QRIS" },
  { value: "debit", label: "Debit" },
  { value: "other", label: "Lainnya" },
] as const

const emptyLine = { inventory_item_id: "", quantity: 0, unit_id: "", unit_price: 0, discount: 0 }

function defaults(): OtherPurchaseInput {
  return {
    invoice_number: "",
    purchase_date: todayInJakarta(),
    supplier_id: "",
    receiving_location_id: "",
    items: [{ ...emptyLine }],
    additional_costs: 0,
    discount: 0,
    payment_method: "cash",
    paid_amount: 0,
    payment_reference: "",
    notes: "",
  }
}

/** Number input that shows blank for 0 and stores NaN-safe numbers. */
function NumberField({
  value,
  onChange,
  label,
  suffix,
  className,
}: {
  value: number
  onChange: (v: number) => void
  label: string
  suffix?: string
  className?: string
}) {
  return (
    <div className="relative">
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        aria-label={label}
        className={className ?? (suffix ? "pr-12 text-right" : "text-right")}
        value={value === 0 || Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.value === "" ? 0 : e.target.valueAsNumber)}
      />
      {suffix ? (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
          {suffix}
        </span>
      ) : null}
    </div>
  )
}

export function OtherPurchaseFormDialog({ data }: { data: PurchaseFormData }) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const form = useForm<OtherPurchaseInput>({ resolver: zodResolver(otherPurchaseSchema), defaultValues: defaults() })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" })
  const values = useWatch({ control: form.control }) as OtherPurchaseInput
  const lines = values.items ?? []
  const totals = purchaseTotals({
    items: lines,
    additional_costs: values.additional_costs ?? 0,
    discount: values.discount ?? 0,
  })

  const itemById = new Map(data.items.map((i) => [i.id, i]))
  const unitById = new Map(data.units.map((u) => [u.id, u]))

  // Units an item can be bought in: its base unit plus any unit with a
  // configured conversion to/from it.
  const unitsFor = (itemId: string) => {
    const base = itemById.get(itemId)?.base_unit_id
    if (!base) return []
    const ids = new Set([base])
    for (const c of data.conversions) {
      if (c.to_unit_id === base) ids.add(c.from_unit_id)
      if (c.from_unit_id === base) ids.add(c.to_unit_id)
    }
    return [...ids].map((id) => unitById.get(id)).filter((u): u is NonNullable<typeof u> => !!u)
  }

  function onSubmit(input: OtherPurchaseInput) {
    startTransition(async () => {
      const result = await recordOtherPurchase(input)
      if (!result.ok) {
        toast.error("Pembelian gagal disimpan", { description: result.error })
        return
      }
      toast.success(`Pembelian ${result.data.invoice_number} tersimpan`, {
        description: `Total ${formatCurrency(result.data.total_cost)}. Stok lokasi penerimaan sudah bertambah.`,
      })
      setOpen(false)
      form.reset(defaults())
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" />
          Catat Pembelian
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Pembelian Bahan Baku & Perlengkapan</DialogTitle>
          <DialogDescription>
            Stok bertambah otomatis dalam satuan dasar. Biaya tambahan dan diskon dibebankan ke nilai persediaan, bukan
            ke pengeluaran operasional.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField
                control={form.control}
                name="purchase_date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tanggal</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="invoice_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>No. Faktur Supplier</FormLabel>
                    <FormControl>
                      <Input placeholder="Otomatis jika kosong" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="supplier_id"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>Supplier</FormLabel>
                    <FormControl>
                      <SearchableSelect
                        value={field.value}
                        onChange={field.onChange}
                        options={data.suppliers.map((s) => ({ value: s.id, label: s.name }))}
                        placeholder="Pilih supplier"
                        searchPlaceholder="Cari supplier..."
                        aria-invalid={!!fieldState.error}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="receiving_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Diterima di</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih lokasi" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {data.locations.map((l) => (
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
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Item Pembelian</p>
                <Button type="button" variant="outline" size="sm" onClick={() => append({ ...emptyLine })}>
                  <Plus className="size-4" />
                  Tambah Item
                </Button>
              </div>
              <div className="divide-y rounded-lg border">
                <div className="hidden grid-cols-[1fr_6rem_6rem_8rem_7rem_7rem_2.5rem] gap-2 bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground lg:grid">
                  <span>Item</span>
                  <span className="text-right">Qty</span>
                  <span>Satuan</span>
                  <span className="text-right">Harga / satuan</span>
                  <span className="text-right">Diskon</span>
                  <span className="text-right">Jumlah</span>
                  <span />
                </div>
                {fields.map((f, index) => {
                  const line = lines[index] ?? emptyLine
                  const lineTotal = (line.quantity || 0) * (line.unit_price || 0) - (line.discount || 0)
                  const unitOptions = unitsFor(line.inventory_item_id)
                  return (
                    <div
                      key={f.id}
                      className="grid grid-cols-2 gap-2 p-3 lg:grid-cols-[1fr_6rem_6rem_8rem_7rem_7rem_2.5rem] lg:items-start"
                    >
                      <FormField
                        control={form.control}
                        name={`items.${index}.inventory_item_id`}
                        render={({ field, fieldState }) => (
                          <FormItem className="col-span-2 lg:col-span-1">
                            <FormControl>
                              <SearchableSelect
                                value={field.value}
                                onChange={(id) => {
                                  field.onChange(id)
                                  form.setValue(`items.${index}.unit_id`, itemById.get(id)?.base_unit_id ?? "")
                                }}
                                options={data.items.map((i) => ({
                                  value: i.id,
                                  label: i.name,
                                  description: i.sku,
                                  disabled: i.id !== field.value && lines.some((l) => l.inventory_item_id === i.id),
                                }))}
                                placeholder="Pilih item"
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
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <NumberField value={field.value} onChange={field.onChange} label="Kuantitas" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`items.${index}.unit_id`}
                        render={({ field }) => (
                          <FormItem>
                            <Select value={field.value} onValueChange={field.onChange} disabled={!unitOptions.length}>
                              <FormControl>
                                <SelectTrigger className="w-full" aria-label="Satuan">
                                  <SelectValue placeholder="Satuan" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {unitOptions.map((u) => (
                                  <SelectItem key={u.id} value={u.id}>
                                    {u.code}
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
                        name={`items.${index}.unit_price`}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <NumberField value={field.value} onChange={field.onChange} label="Harga per satuan" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`items.${index}.discount`}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <NumberField value={field.value} onChange={field.onChange} label="Diskon item" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <p className="self-center text-right text-sm font-medium">{formatCurrency(lineTotal)}</p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="justify-self-end"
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
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="payment_method"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Metode Bayar</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {PAYMENT_METHODS.map((m) => (
                              <SelectItem key={m.value} value={m.value}>
                                {m.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="paid_amount"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between">
                          <FormLabel>Dibayar</FormLabel>
                          <button
                            type="button"
                            className="text-xs font-medium text-primary hover:underline"
                            onClick={() => form.setValue("paid_amount", Math.max(0, totals.total), { shouldValidate: true })}
                          >
                            Lunas
                          </button>
                        </div>
                        <FormControl>
                          <NumberField value={field.value} onChange={field.onChange} label="Jumlah dibayar" />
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
                        <Textarea rows={2} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{formatCurrency(totals.subtotal)}</span>
                </div>
                <FormField
                  control={form.control}
                  name="additional_costs"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-4 space-y-0">
                      <FormLabel className="font-normal text-muted-foreground">Biaya tambahan (ongkir, dll)</FormLabel>
                      <FormControl>
                        <NumberField value={field.value} onChange={field.onChange} label="Biaya tambahan" className="h-8 w-36 text-right" />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="discount"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-4 space-y-0">
                      <FormLabel className="font-normal text-muted-foreground">Diskon faktur</FormLabel>
                      <FormControl>
                        <NumberField value={field.value} onChange={field.onChange} label="Diskon faktur" className="h-8 w-36 text-right" />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <div className="flex justify-between border-t pt-2 text-base font-semibold">
                  <span>Total</span>
                  <span>{formatCurrency(totals.total)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Sisa hutang</span>
                  <span>{formatCurrency(Math.max(0, totals.total - (values.paid_amount || 0)))}</span>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Menyimpan..." : "Simpan Pembelian"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
