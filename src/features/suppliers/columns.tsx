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
import { toggleSupplierActive } from "./actions"
import { SupplierFormDialog } from "./supplier-form-dialog"

export type SupplierRow = {
  id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  is_active: boolean
}

export const supplierColumns: ColumnDef<SupplierRow>[] = [
  { accessorKey: "name", header: "Nama Supplier" },
  { accessorKey: "phone", header: "Telepon", cell: ({ row }) => row.original.phone || "-" },
  { accessorKey: "address", header: "Alamat", cell: ({ row }) => row.original.address || "-" },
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
      const supplier = row.original
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <SupplierFormDialog
              supplier={supplier}
              trigger={
                <DropdownMenuItem onSelect={(e) => e.preventDefault()}>Edit</DropdownMenuItem>
              }
            />
            <ConfirmDialog
              trigger={
                <DropdownMenuItem onSelect={(e) => e.preventDefault()} variant={supplier.is_active ? "destructive" : "default"}>
                  {supplier.is_active ? "Nonaktifkan" : "Aktifkan"}
                </DropdownMenuItem>
              }
              title={supplier.is_active ? "Nonaktifkan supplier?" : "Aktifkan supplier?"}
              description={`Supplier "${supplier.name}" akan ${supplier.is_active ? "dinonaktifkan" : "diaktifkan"}.`}
              destructive={supplier.is_active}
              onConfirm={async () => {
                const result = await toggleSupplierActive(supplier.id, !supplier.is_active)
                if (result?.error) {
                  toast.error("Gagal mengubah status", { description: result.error })
                  return
                }
                toast.success("Status supplier berhasil diubah")
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
