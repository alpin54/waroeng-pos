"use client"

import type { ColumnDef } from "@tanstack/react-table"
import { MoreHorizontal } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { formatNumber } from "@/lib/utils/format"
import { INVENTORY_ITEM_TYPE_LABELS, type InventoryItemInput } from "@/lib/validations/inventory-item"
import { toggleInventoryItemActive } from "./actions"
import { ItemFormDialog, type UnitOption } from "./item-form-dialog"

export type InventoryItemRow = {
  id: string
  sku: string
  name: string
  type: InventoryItemInput["type"]
  min_stock_threshold: number
  is_active: boolean
  base_unit_id: string
  notes: string | null
  base_unit: { code: string } | null
}

export function makeInventoryItemColumns(units: UnitOption[]): ColumnDef<InventoryItemRow>[] {
  return [
    { accessorKey: "sku", header: "SKU" },
    { accessorKey: "name", header: "Nama Item" },
    {
      accessorKey: "type",
      header: "Tipe",
      cell: ({ row }) => <Badge variant="outline">{INVENTORY_ITEM_TYPE_LABELS[row.original.type]}</Badge>,
    },
    {
      accessorKey: "min_stock_threshold",
      header: "Stok Minimum",
      cell: ({ row }) => `${formatNumber(row.original.min_stock_threshold)} ${row.original.base_unit?.code ?? ""}`,
    },
    {
      accessorKey: "is_active",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={row.original.is_active ? "default" : "secondary"}>
          {row.original.is_active ? "Aktif" : "Nonaktif"}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const item = row.original
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <ItemFormDialog
                units={units}
                item={item}
                trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Edit</DropdownMenuItem>}
              />
              <ConfirmDialog
                trigger={
                  <DropdownMenuItem onSelect={(e) => e.preventDefault()} variant={item.is_active ? "destructive" : "default"}>
                    {item.is_active ? "Nonaktifkan" : "Aktifkan"}
                  </DropdownMenuItem>
                }
                title={item.is_active ? "Nonaktifkan item?" : "Aktifkan item?"}
                description={`Item "${item.name}" akan ${item.is_active ? "dinonaktifkan" : "diaktifkan"}.`}
                destructive={item.is_active}
                onConfirm={async () => {
                  const result = await toggleInventoryItemActive(item.id, !item.is_active)
                  if (result?.error) {
                    toast.error("Gagal mengubah status", { description: result.error })
                    return
                  }
                  toast.success("Status item berhasil diubah")
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        )
      },
    },
  ]
}
