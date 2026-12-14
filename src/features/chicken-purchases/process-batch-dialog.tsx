"use client"

import { useMemo, useState, useTransition } from "react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { createClient } from "@/lib/supabase/client"
import { formatNumber } from "@/lib/utils/format"

export type TemplatePart = {
  inventory_item_id: string
  item_name: string
  default_quantity_per_chicken: number
  cost_allocation_weight: number
}

export function ProcessBatchDialog({
  trigger,
  purchaseId,
  templateId,
  templateParts,
  wholeChickenItemId,
  processingLocationId,
  remainingChickens,
  userId,
  onProcessed,
}: {
  trigger: React.ReactNode
  purchaseId: string
  templateId: string
  templateParts: TemplatePart[]
  wholeChickenItemId: string
  processingLocationId: string
  remainingChickens: number
  userId: string
  onProcessed?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [chickensProcessed, setChickensProcessed] = useState(remainingChickens)
  const [actuals, setActuals] = useState<Record<string, number>>(() =>
    Object.fromEntries(templateParts.map((p) => [p.inventory_item_id, p.default_quantity_per_chicken * remainingChickens]))
  )

  const expected = useMemo(
    () =>
      Object.fromEntries(
        templateParts.map((p) => [p.inventory_item_id, p.default_quantity_per_chicken * chickensProcessed])
      ),
    [templateParts, chickensProcessed]
  )

  function resetToDefaults(count: number) {
    setChickensProcessed(count)
    setActuals(Object.fromEntries(templateParts.map((p) => [p.inventory_item_id, p.default_quantity_per_chicken * count])))
  }

  function onSubmit() {
    if (chickensProcessed <= 0 || chickensProcessed > remainingChickens) {
      toast.error("Jumlah ayam yang diproses tidak valid")
      return
    }

    startTransition(async () => {
      const supabase = createClient()
      const { error } = await supabase.rpc("process_chicken_batch", {
        p_payload: {
          purchase_id: purchaseId,
          template_id: templateId,
          processing_location_id: processingLocationId,
          whole_chicken_item_id: wholeChickenItemId,
          chickens_processed: chickensProcessed,
          abnormal_waste_cost: 0,
          processed_by: userId,
          items: templateParts.map((p) => ({
            inventory_item_id: p.inventory_item_id,
            actual_quantity: actuals[p.inventory_item_id] ?? 0,
            cost_allocation_weight: p.cost_allocation_weight,
          })),
        },
      })

      if (error) {
        toast.error("Gagal memproses ayam", { description: error.message })
        return
      }

      toast.success("Ayam berhasil diproses")
      setOpen(false)
      onProcessed?.()
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Proses Pemotongan Ayam</DialogTitle>
          <DialogDescription>
            Sisa ayam utuh: {formatNumber(remainingChickens)} ekor. Sesuaikan hasil aktual bila berbeda dari default.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Jumlah Ayam Diproses</Label>
            <Input
              type="number"
              max={remainingChickens}
              value={chickensProcessed}
              onChange={(e) => resetToDefaults(Number(e.target.value))}
            />
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bagian</TableHead>
                <TableHead>Ekspektasi</TableHead>
                <TableHead>Aktual</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templateParts.map((part) => (
                <TableRow key={part.inventory_item_id}>
                  <TableCell className="font-medium">{part.item_name}</TableCell>
                  <TableCell className="text-muted-foreground">{formatNumber(expected[part.inventory_item_id])}</TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      step="any"
                      className="w-24"
                      value={actuals[part.inventory_item_id] ?? 0}
                      onChange={(e) =>
                        setActuals((prev) => ({ ...prev, [part.inventory_item_id]: Number(e.target.value) }))
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <DialogFooter>
          <Button onClick={onSubmit} disabled={isPending}>
            {isPending ? "Memproses..." : "Proses Sekarang"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
