"use client"

import { useState } from "react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Plus, Trash2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { stockTransferSchema, type StockTransferInput } from "@/lib/validations/stock-transfer"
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

interface StockTransferFormDialogProps {
  locations: Array<{ id: string; name: string }>
  inventoryItems: Array<{ id: string; name: string }>
  onSuccess?: () => void
}

export function StockTransferFormDialog({
  locations,
  inventoryItems,
  onSuccess,
}: StockTransferFormDialogProps) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const supabase = createClient()

  const form = useForm<StockTransferInput>({
    resolver: zodResolver(stockTransferSchema),
    defaultValues: {
      transfer_date: new Date().toISOString().split("T")[0],
      source_location_id: "",
      destination_location_id: "",
      items: [
        {
          inventory_item_id: "",
          quantity: 0,
        },
      ],
      notes: null,
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  })

  const selectedItems = form.watch("items")
  const sourceId = form.watch("source_location_id")
  const destId = form.watch("destination_location_id")

  async function onSubmit(data: StockTransferInput) {
    try {
      if (sourceId === destId) {
        toast.error("Lokasi sumber dan tujuan tidak boleh sama")
        return
      }

      setPending(true)

      // Create transfer record
      const { data: transfer, error: transferError } = await supabase
        .from("stock_transfers")
        .insert({
          transfer_date: data.transfer_date,
          source_location_id: sourceId,
          destination_location_id: destId,
          status: "draft",
          notes: data.notes,
        })
        .select()

      if (transferError || !transfer?.[0]) {
        console.error("Insert error:", transferError)
        toast.error(`Gagal: ${transferError?.message || "Gagal membuat transfer"}`)
        return
      }

      const transferId = transfer[0].id

      // Create transfer items
      const { error: itemsError } = await supabase
        .from("stock_transfer_items")
        .insert(
          data.items.map(item => ({
            stock_transfer_id: transferId,
            inventory_item_id: item.inventory_item_id,
            quantity: item.quantity,
            received_quantity: 0,
          }))
        )

      if (itemsError) {
        console.error("Items insert error:", itemsError)
        toast.error(`Gagal: ${itemsError.message}`)
        // Should ideally rollback the transfer insert, but for now just warn
        return
      }

      toast.success(
        `Transfer stok berhasil dibuat dengan nomor: ${transfer[0].transfer_number}`
      )
      form.reset()
      setOpen(false)
      onSuccess?.()
    } catch (err) {
      console.error("Error:", err)
      toast.error("Terjadi kesalahan saat membuat transfer stok")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          Buat Transfer Stok
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Buat Transfer Stok</DialogTitle>
          <DialogDescription>
            Pindahkan stok dari satu lokasi ke lokasi lain
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="transfer_date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tanggal Transfer</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="space-y-2"></div>

              <FormField
                control={form.control}
                name="source_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lokasi Sumber</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Pilih lokasi sumber" />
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
                name="destination_location_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lokasi Tujuan</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Pilih lokasi tujuan" />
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
            </div>

            {/* Items Table */}
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted border-b">
                  <tr>
                    <th className="text-left p-2 font-medium">Item</th>
                    <th className="text-right p-2 font-medium w-24">Qty</th>
                    <th className="text-center p-2 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((field, index) => (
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
                  ))}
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
                    <Textarea
                      placeholder="Catatan transfer..."
                      className="h-20"
                      {...field}
                      value={field.value || ""}
                    />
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
                {pending ? "Menyimpan..." : "Buat Transfer"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
