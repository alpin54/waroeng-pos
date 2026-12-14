"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { updateCuttingTemplateItem } from "./actions"

export type CuttingTemplateItemRow = {
  id: string
  inventory_item_id: string
  item_name: string
  default_quantity_per_chicken: number
  cost_allocation_weight: number
}

export function TemplateEditor({ templateId, items }: { templateId: string; items: CuttingTemplateItemRow[] }) {
  const [rows, setRows] = useState(items)
  const [isPending, startTransition] = useTransition()
  const [dirtyId, setDirtyId] = useState<string | null>(null)

  function updateRow(id: string, field: "default_quantity_per_chicken" | "cost_allocation_weight", value: number) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)))
    setDirtyId(id)
  }

  function saveRow(row: CuttingTemplateItemRow) {
    startTransition(async () => {
      const result = await updateCuttingTemplateItem(
        templateId,
        row.inventory_item_id,
        row.default_quantity_per_chicken,
        row.cost_allocation_weight
      )
      if (result?.error) {
        toast.error("Gagal menyimpan", { description: result.error })
        return
      }
      toast.success(`Konfigurasi ${row.item_name} disimpan`)
      setDirtyId(null)
    })
  }

  const totalDefaultOutput = rows.reduce((sum, r) => sum + r.default_quantity_per_chicken, 0)

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Bagian Ayam</TableHead>
            <TableHead>Jumlah Default / Ekor</TableHead>
            <TableHead>Bobot Alokasi Biaya</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="font-medium">{row.item_name}</TableCell>
              <TableCell>
                <Input
                  type="number"
                  step="any"
                  className="w-28"
                  value={row.default_quantity_per_chicken}
                  onChange={(e) => updateRow(row.id, "default_quantity_per_chicken", Number(e.target.value))}
                />
              </TableCell>
              <TableCell>
                <Input
                  type="number"
                  step="any"
                  className="w-28"
                  value={row.cost_allocation_weight}
                  onChange={(e) => updateRow(row.id, "cost_allocation_weight", Number(e.target.value))}
                />
              </TableCell>
              <TableCell>
                {dirtyId === row.id ? (
                  <Button size="sm" disabled={isPending} onClick={() => saveRow(row)}>
                    Simpan
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm text-muted-foreground">
        Total output default: <span className="font-medium text-foreground">{totalDefaultOutput} pcs</span> per ekor ayam.
      </p>
    </div>
  )
}
