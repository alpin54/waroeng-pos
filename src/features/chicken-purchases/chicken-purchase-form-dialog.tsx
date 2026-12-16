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
import { CurrencyInput } from "@/components/shared/currency-input"
import { createClient } from "@/lib/supabase/client"
import { formatCurrency, todayInJakarta } from "@/lib/utils/format"
import { chickenPurchaseSchema, type ChickenPurchaseInput } from "@/lib/validations/chicken-purchase"

export type SupplierOption = { id: string; name: string }
export type LocationOption = { id: string; name: string }

export function ChickenPurchaseFormDialog({
  trigger,
  suppliers,
  locations,
  wholeChickenItemId,
  userId,
  onCreated,
}: {
  trigger: React.ReactNode
  suppliers: SupplierOption[]
  locations: LocationOption[]
  wholeChickenItemId: string
  userId: string
  onCreated?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const form = useForm<ChickenPurchaseInput>({
    resolver: zodResolver(chickenPurchaseSchema),
    defaultValues: {
      purchase_date: todayInJakarta(),
      supplier_id: "",
      receiving_location_id: "",
      total_weight_kg: 0,
      total_chickens: 0,
      pricing_method: "per_kg",
      purchase_price: 0,
      additional_costs: 0,
      discount: 0,
      paid_amount: 0,
      payment_method: "bank_transfer",
      payment_reference: "",
      notes: "",
    },
  })

  const values = form.watch()
  const subtotal =
    values.pricing_method === "per_kg"
      ? values.purchase_price * values.total_weight_kg
      : values.pricing_method === "per_chicken"
        ? values.purchase_price * values.total_chickens
        : values.purchase_price
  const total = subtotal + (values.additional_costs || 0) - (values.discount || 0)
  const avgCostPerChicken = values.total_chickens > 0 ? total / values.total_chickens : 0
  const totalDue = Math.round(total * 100) / 100

  function onSubmit(values: ChickenPurchaseInput) {
    if (values.paid_amount > totalDue) {
      form.setError("paid_amount", { message: "Jumlah dibayar melebihi total pembelian" })
      return
    }
    startTransition(async () => {
      const supabase = createClient()
      const { error } = await supabase.rpc("record_chicken_purchase", {
        p_payload: {
          ...values,
          whole_chicken_item_id: wholeChickenItemId,
          created_by: userId,
        },
      })

      if (error) {
        toast.error("Gagal mencatat pembelian ayam", { description: error.message })
        return
      }

      toast.success("Pembelian ayam berhasil dicatat")
      setOpen(false)
      form.reset()
      onCreated?.()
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pembelian Ayam</DialogTitle>
          <DialogDescription>Catat pembelian ayam utuh dari supplier.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="purchase_date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tanggal Pembelian</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="supplier_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Supplier</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih supplier" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {suppliers.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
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
              name="receiving_location_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Lokasi Penerimaan</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pilih lokasi" />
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
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="total_weight_kg"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Total Berat (kg)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="total_chickens"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Jumlah Ayam (ekor)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="pricing_method"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Metode Harga</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="per_kg">Per Kilogram</SelectItem>
                        <SelectItem value="per_chicken">Per Ekor</SelectItem>
                        <SelectItem value="manual_total">Total Manual</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="purchase_price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Harga</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="additional_costs"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Biaya Tambahan</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="discount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Diskon</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        value={field.value}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Pembayaran</p>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={values.paid_amount === 0 ? "default" : "outline"}
                    onClick={() => form.setValue("paid_amount", 0, { shouldValidate: true })}
                  >
                    Belum bayar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={total > 0 && values.paid_amount === totalDue ? "default" : "outline"}
                    disabled={total <= 0}
                    onClick={() => form.setValue("paid_amount", totalDue, { shouldValidate: true })}
                  >
                    Lunas
                  </Button>
                </div>
              </div>
              <FormField
                control={form.control}
                name="paid_amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Jumlah dibayar sekarang</FormLabel>
                    <FormControl>
                      <CurrencyInput
                        value={field.value ? String(Math.round(field.value)) : ""}
                        onValueChange={(digits) => field.onChange(digits ? Number(digits) : 0)}
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      {values.paid_amount <= 0
                        ? "Belum dibayar. Pelunasan dicatat nanti dari Riwayat Pembelian."
                        : values.paid_amount >= totalDue
                          ? "Lunas."
                          : `Dibayar sebagian, sisa ${formatCurrency(total - values.paid_amount)}.`}
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {values.paid_amount > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="payment_method"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Metode</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="bank_transfer">Transfer Bank</SelectItem>
                            <SelectItem value="cash">Tunai</SelectItem>
                            <SelectItem value="qris">QRIS</SelectItem>
                            <SelectItem value="debit">Debit</SelectItem>
                            <SelectItem value="other">Lainnya</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="payment_reference"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>No. referensi</FormLabel>
                        <FormControl>
                          <Input placeholder="Opsional" maxLength={100} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              ) : null}
            </div>
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Catatan (opsional)" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Biaya</span>
                <span className="font-medium">
                  {total.toLocaleString("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Rata-rata Biaya / Ekor</span>
                <span className="font-medium">
                  {avgCostPerChicken.toLocaleString("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 })}
                </span>
              </div>
            </div>

            <DialogFooter>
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
