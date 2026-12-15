"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { Plus, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency } from "@/lib/utils/format"
import { productSchema, type ProductInput } from "@/lib/validations/product"
import { saveProduct } from "./actions"

export type ProductFormOptions = {
  categories: { id: string; name: string }[]
  outlets: { id: string; name: string }[]
}

function moneyValue(value: number | null) {
  return value === null || Number.isNaN(value) ? "" : value
}

export function ProductFormDialog({
  trigger,
  product,
  options,
}: {
  trigger: React.ReactNode
  product?: ProductInput
  options: ProductFormOptions
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const initial = (): ProductInput => {
    const base: ProductInput = product ?? {
      id: null,
      name: "",
      sku: "",
      barcode: "",
      category_id: "",
      description: "",
      image_url: "",
      selling_price: 0,
      is_active: true,
      restrict_outlets: false,
      outlets: [],
      variants: [],
    }
    // Always show one row per outlet; unknown outlets default to available.
    const byId = new Map(base.outlets.map((o) => [o.outlet_id, o]))
    return {
      ...base,
      outlets: options.outlets.map(
        (o) => byId.get(o.id) ?? { outlet_id: o.id, is_available: !base.restrict_outlets, selling_price: null }
      ),
    }
  }

  const form = useForm<ProductInput>({ resolver: zodResolver(productSchema), defaultValues: initial() })
  const variants = useFieldArray({ control: form.control, name: "variants" })
  const restrict = useWatch({ control: form.control, name: "restrict_outlets" })
  const basePrice = useWatch({ control: form.control, name: "selling_price" })
  const variantValues = useWatch({ control: form.control, name: "variants" })

  function onSubmit(values: ProductInput) {
    startTransition(async () => {
      const result = await saveProduct(values)
      if (!result.ok) {
        toast.error("Produk gagal disimpan", { description: result.error })
        return
      }
      toast.success(product ? "Produk diperbarui" : "Produk ditambahkan", {
        description: product ? undefined : "Lanjutkan dengan mengatur resep agar stok terpotong otomatis.",
      })
      setOpen(false)
      if (!product) form.reset(initial())
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isPending) return
        setOpen(next)
        if (next) form.reset(initial())
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? `Edit ${product.name}` : "Tambah Produk"}</DialogTitle>
          <DialogDescription>
            Produk adalah menu yang dijual di POS. Bahan baku diatur terpisah melalui Resep Produk.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Nama Produk</FormLabel>
                    <FormControl>
                      <Input placeholder="Paket Ayam Penyet Dada" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="sku"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>SKU</FormLabel>
                    <FormControl>
                      <Input placeholder="PKT-DADA" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="category_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Kategori</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih kategori" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {options.categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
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
                name="selling_price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Harga Jual</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={500}
                        value={moneyValue(field.value)}
                        onChange={(e) => field.onChange(e.target.value === "" ? Number.NaN : e.target.valueAsNumber)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="barcode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Barcode (opsional)</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="image_url"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>URL Gambar (opsional)</FormLabel>
                    <FormControl>
                      <Input placeholder="https://..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Deskripsi (opsional)</FormLabel>
                    <FormControl>
                      <Textarea rows={2} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="is_active"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-2">
                    <div>
                      <FormLabel>Aktif</FormLabel>
                      <FormDescription>Produk nonaktif tidak tampil di POS.</FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>

            <Separator />

            <section className="space-y-3">
              <FormField
                control={form.control}
                name="restrict_outlets"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-4">
                    <div>
                      <FormLabel>Atur per outlet</FormLabel>
                      <FormDescription>
                        Nonaktif: dijual di semua outlet dengan harga dasar.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
              {restrict ? (
                <div className="divide-y rounded-lg border">
                  {options.outlets.map((outlet, index) => (
                    <div key={outlet.id} className="grid grid-cols-[1fr_10rem] items-center gap-3 p-3">
                      <FormField
                        control={form.control}
                        name={`outlets.${index}.is_available`}
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2 space-y-0">
                            <FormControl>
                              <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                            </FormControl>
                            <FormLabel className="font-normal">{outlet.name}</FormLabel>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`outlets.${index}.selling_price`}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <Input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                placeholder={`Dasar ${formatCurrency(basePrice)}`}
                                aria-label={`Harga khusus ${outlet.name}`}
                                className="text-right"
                                value={moneyValue(field.value)}
                                onChange={(e) => field.onChange(e.target.value === "" ? null : e.target.valueAsNumber)}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            <Separator />

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Varian</p>
                  <p className="text-sm text-muted-foreground">
                    Contoh: Dada, Paha Atas, Paha Bawah. Setiap varian punya resep sendiri.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => variants.append({ id: null, name: "", price_delta: 0, is_active: true })}
                >
                  <Plus className="size-4" />
                  Varian
                </Button>
              </div>
              {variants.fields.length > 0 ? (
                <div className="divide-y rounded-lg border">
                  {variants.fields.map((f, index) => {
                    const v = variantValues[index]
                    return (
                      <div key={f.id} className="grid grid-cols-[1fr_8rem_auto] items-start gap-2 p-3">
                        <FormField
                          control={form.control}
                          name={`variants.${index}.name`}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input placeholder="Nama varian" aria-label="Nama varian" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`variants.${index}.price_delta`}
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  type="number"
                                  inputMode="numeric"
                                  step={500}
                                  aria-label="Selisih harga"
                                  className="text-right"
                                  value={moneyValue(field.value)}
                                  onChange={(e) => field.onChange(e.target.value === "" ? 0 : e.target.valueAsNumber)}
                                />
                              </FormControl>
                              <p className="text-right text-xs text-muted-foreground">
                                = {formatCurrency((basePrice || 0) + (v?.price_delta || 0))}
                              </p>
                            </FormItem>
                          )}
                        />
                        {v?.id ? (
                          <FormField
                            control={form.control}
                            name={`variants.${index}.is_active`}
                            render={({ field }) => (
                              <FormItem className="flex items-center gap-2 space-y-0 pt-2">
                                <FormControl>
                                  <Switch
                                    checked={field.value}
                                    onCheckedChange={field.onChange}
                                    aria-label="Varian aktif"
                                  />
                                </FormControl>
                              </FormItem>
                            )}
                          />
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Hapus varian"
                            onClick={() => variants.remove(index)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : null}
              {form.formState.errors.variants?.root?.message || form.formState.errors.variants?.message ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.variants?.root?.message ?? form.formState.errors.variants?.message}
                </p>
              ) : null}
            </section>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Menyimpan..." : "Simpan Produk"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
