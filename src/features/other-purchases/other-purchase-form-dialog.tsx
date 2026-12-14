"use client"

import { useState } from "react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Plus, Trash2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { otherPurchaseSchema, type OtherPurchaseInput } from "@/lib/validations/other-purchase"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { toast } from "sonner"
import { formatCurrency } from "@/lib/utils/format"

interface OtherPurchaseFormDialogProps {
  suppliers: Array<{ id: string; name: string }>
  locations: Array<{ id: string; name: string }>
  inventoryItems: Array<{
    id: string
    name: string
    base_unit_id: string
  }>
  units: Array<{ id: string; code: string }>
  onSuccess?: () => void
}

export function OtherPurchaseFormDialog({
  suppliers,
  locations,
  inventoryItems,
  units,
  onSuccess,
}: OtherPurchaseFormDialogProps) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const supabase = createClient()

  const form = useForm<OtherPurchaseInput>({
    resolver: zodResolver(otherPurchaseSchema),
    defaultValues: {
      purchase_date: new Date().toISOString().split("T")[0],
      supplier_id: "",
      receiving_location_id: "",
      items: [
        {
          inventory_item_id: "",
          quantity: 0,
          unit_id: "",
          unit_price: 0,
          discount: 0,
          notes: null,
        },
      ],
      payment_status: "unpaid",
      notes: null,
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  })

  const selectedItems = form.watch("items")

  async function onSubmit(data: OtherPurchaseInput) {
    try {
      setPending(true)

      const totalAmount = selectedItems.reduce((sum, item) => {
        return sum + item.quantity * item.unit_price - (item.discount || 0)
      }, 0)

      const payload = {
        p_purchase_date: data.purchase_date,
        p_supplier_id: data.supplier_id,
        p_receiving_location_id: data.receiving_location_id,
        p_total_amount: totalAmount,
        p_items: data.items.map(item => ({
          inventory_item_id: item.inventory_item_id,
          quantity: item.quantity,
          unit_id: item.unit_id,
          unit_price: item.unit_price,
          discount: item.discount || 0,
          notes: item.notes,
        })),
        p_payment_status: data.payment_status,
        p_notes: data.notes,
      }

      const { data: result, error } = await supabase.rpc("record_other_purchase", payload)

      if (error) {
        console.error("RPC error:", error)
        toast.error(`Gagal: ${error.message}`)
        return
      }

      toast.success(
        `Pembelian ${formatCurrency(totalAmount)} berhasil dicatat sebagai ${result.invoice_number}`
      )
      form.reset()
      setOpen(false)
      onSuccess?.()
    } catch (err) {
      console.error("Error:", err)
      toast.error("Terjadi kesalahan saat mencatat pembelian")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          Tambah Pembelian Lainnya
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tambah Pembelian Bahan Baku & Lainnya</DialogTitle>
          <DialogDescription>
            Catat pembelian bahan baku, bumbu, kemasan, dan item lainnya dari supplier
          </DialogDescription>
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
                        <SelectTrigger>
                          <SelectValue placeholder="Pilih supplier" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {suppliers.map(s => (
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

              <FormField
                control={form.control}
                name="receiving_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lokasi Penerimaan</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Pilih lokasi" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {locations.map(l => (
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

              <FormField
                control={form.control}
                name="payment_status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Status Pembayaran</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="unpaid">Belum Dibayar</SelectItem>
                        <SelectItem value="partial">Sebagian Dibayar</SelectItem>
                        <SelectItem value="paid">Lunas</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Items Table */}
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted border-b">
                  <tr>
                    <th className="text-left p-2 font-medium">Item</th>
                    <th className="text-right p-2 font-medium w-20">Qty</th>
                    <th className="text-left p-2 font-medium w-24">Satuan</th>
                    <th className="text-right p-2 font-medium w-32">Harga Satuan</th>
                    <th className="text-right p-2 font-medium w-24">Diskon</th>
                    <th className="text-right p-2 font-medium w-24">Subtotal</th>
                    <th className="text-center p-2 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((field, index) => {
                    const item = selectedItems[index]
                    const selectedInventoryItem = inventoryItems.find(
                      i => i.id === item?.inventory_item_id
                    )
                    const subtotal =
                      (item?.quantity || 0) * (item?.unit_price || 0) - (item?.discount || 0)

                    return (
                      <tr key={field.id} className="border-b hover:bg-muted/50">
                        <td className="p-2">
                          <FormField
                            control={form.control}
                            name={`items.${index}.inventory_item_id`}
                            render={({ field }) => (
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger className="h-8">
                                  <SelectValue placeholder="Pilih item" />
                                </SelectTrigger>
                                <SelectContent>
                                  {inventoryItems.map(i => (
                                    <SelectItem key={i.id} value={i.id}>
                                      {i.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </td>
                        <td className="p-2">
                          <FormField
                            control={form.control}
                            name={`items.${index}.quantity`}
                            render={({ field }) => (
                              <Input
                                type="number"
                                step="0.01"
                                className="h-8 text-right"
                                {...field}
                                onChange={e => field.onChange(Number(e.target.value))}
                              />
                            )}
                          />
                        </td>
                        <td className="p-2">
                          <FormField
                            control={form.control}
                            name={`items.${index}.unit_id`}
                            render={({ field }) => (
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger className="h-8">
                                  <SelectValue placeholder="Unit" />
                                </SelectTrigger>
                                <SelectContent>
                                  {units.map(u => (
                                    <SelectItem key={u.id} value={u.id}>
                                      {u.code}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </td>
                        <td className="p-2">
                          <FormField
                            control={form.control}
                            name={`items.${index}.unit_price`}
                            render={({ field }) => (
                              <Input
                                type="number"
                                step="1"
                                className="h-8 text-right"
                                {...field}
                                onChange={e => field.onChange(Number(e.target.value))}
                              />
                            )}
                          />
                        </td>
                        <td className="p-2">
                          <FormField
                            control={form.control}
                            name={`items.${index}.discount`}
                            render={({ field }) => (
                              <Input
                                type="number"
                                step="1"
                                className="h-8 text-right"
                                {...field}
                                onChange={e => field.onChange(Number(e.target.value))}
                              />
                            )}
                          />
                        </td>
                        <td className="p-2 text-right font-medium">
                          {formatCurrency(subtotal)}
                        </td>
                        <td className="p-2 text-center">
                          {fields.length > 1 && (
                            <button
                              type="button"
                              onClick={() => remove(index)}
                              className="text-destructive hover:bg-destructive/10 rounded p-1"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                append({
                  inventory_item_id: "",
                  quantity: 0,
                  unit_id: "",
                  unit_price: 0,
                  discount: 0,
                  notes: null,
                })
              }
            >
              <Plus className="h-4 w-4 mr-2" />
              Tambah Item
            </Button>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Catatan pembelian..." className="h-20" {...field} value={field.value || ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Menyimpan..." : "Simpan Pembelian"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
