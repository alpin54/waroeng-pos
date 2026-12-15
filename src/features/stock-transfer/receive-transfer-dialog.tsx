"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useState, useTransition } from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency, formatQuantity } from "@/lib/utils/format"
import { stockTransferReceiveSchema, type StockTransferReceiveInput } from "@/lib/validations/stock-transfer"
import { receiveStockTransfer } from "./actions"
import type { TransferRow } from "./types"

export function ReceiveTransferDialog({
  transfer,
  open,
  onOpenChange,
}: {
  transfer: TransferRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [isPending, startTransition] = useTransition()
  const [confirmShortage, setConfirmShortage] = useState(false)

  const form = useForm<StockTransferReceiveInput>({
    resolver: zodResolver(stockTransferReceiveSchema),
    defaultValues: {
      transfer_id: transfer.id,
      notes: "",
      items: transfer.lines.map((line) => ({
        transfer_item_id: line.id,
        quantity_sent: line.quantity_sent,
        quantity_received: line.quantity_sent,
        notes: "",
      })),
    },
  })

  const values = useWatch({ control: form.control, name: "items" })
  const shortageValue = transfer.lines.reduce((sum, line, index) => {
    const received = values[index]?.quantity_received ?? line.quantity_sent
    const missing = Math.max(0, line.quantity_sent - (Number.isNaN(received) ? 0 : received))
    return sum + missing * line.unit_cost
  }, 0)
  const hasShortage = transfer.lines.some((line, index) => (values[index]?.quantity_received ?? 0) < line.quantity_sent)

  function onSubmit(input: StockTransferReceiveInput) {
    if (hasShortage && !confirmShortage) {
      setConfirmShortage(true)
      return
    }
    startTransition(async () => {
      const result = await receiveStockTransfer(input)
      if (!result.ok) {
        toast.error("Penerimaan gagal", { description: result.error })
        return
      }
      toast.success(`Transfer ${transfer.transfer_number} diterima`, {
        description:
          result.data.shortage_value > 0
            ? `Selisih ${formatCurrency(result.data.shortage_value)} dicatat sebagai kerugian persediaan.`
            : "Stok lokasi tujuan sudah bertambah.",
      })
      onOpenChange(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Terima Transfer {transfer.transfer_number}</DialogTitle>
          <DialogDescription>
            {transfer.source_name} → {transfer.destination_name}. Masukkan jumlah fisik yang benar-benar diterima.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="divide-y rounded-lg border">
              <div className="hidden grid-cols-[1fr_7rem_9rem] gap-3 bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground sm:grid">
                <span>Item</span>
                <span className="text-right">Dikirim</span>
                <span className="text-right">Diterima</span>
              </div>
              {transfer.lines.map((line, index) => {
                const received = values[index]?.quantity_received ?? 0
                const short = received < line.quantity_sent
                return (
                  <div key={line.id} className="grid gap-2 p-3 sm:grid-cols-[1fr_7rem_9rem] sm:items-start sm:gap-3">
                    <div>
                      <p className="text-sm font-medium">{line.item_name}</p>
                      {short ? (
                        <FormField
                          control={form.control}
                          name={`items.${index}.notes`}
                          render={({ field }) => (
                            <FormItem className="mt-2">
                              <FormControl>
                                <Input placeholder="Keterangan selisih (rusak, hilang, ...)" className="h-8" {...field} />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                      ) : null}
                    </div>
                    <p className="text-sm text-muted-foreground sm:pt-2 sm:text-right">
                      <span className="sm:hidden">Dikirim: </span>
                      {formatQuantity(line.quantity_sent, line.unit)}
                    </p>
                    <FormField
                      control={form.control}
                      name={`items.${index}.quantity_received`}
                      render={({ field }) => (
                        <FormItem>
                          <div className="relative">
                            <FormControl>
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min={0}
                                aria-label={`Jumlah diterima ${line.item_name}`}
                                className="pr-12 text-right"
                                value={Number.isNaN(field.value) ? "" : field.value}
                                onChange={(e) => {
                                  setConfirmShortage(false)
                                  field.onChange(e.target.value === "" ? Number.NaN : e.target.valueAsNumber)
                                }}
                              />
                            </FormControl>
                            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                              {line.unit}
                            </span>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                )
              })}
            </div>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan Penerimaan</FormLabel>
                  <FormControl>
                    <Textarea rows={2} placeholder="Opsional" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {hasShortage ? (
              <Alert variant="destructive">
                <AlertDescription>
                  Ada selisih penerimaan senilai <strong>{formatCurrency(shortageValue)}</strong>. Selisih akan dicatat
                  sebagai kerugian persediaan di lokasi sumber dan tidak dapat diubah setelah disimpan.
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending
                  ? "Menyimpan..."
                  : hasShortage && confirmShortage
                    ? "Ya, Simpan dengan Selisih"
                    : "Konfirmasi Penerimaan"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
