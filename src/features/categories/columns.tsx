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
import { toggleCategoryActive } from "./actions"
import { CategoryFormDialog } from "./category-form-dialog"

export type CategoryRow = {
  id: string
  name: string
  description: string | null
  sort_order: number
  is_active: boolean
}

export const categoryColumns: ColumnDef<CategoryRow>[] = [
  { accessorKey: "sort_order", header: "Urutan" },
  { accessorKey: "name", header: "Nama Kategori" },
  { accessorKey: "description", header: "Deskripsi", cell: ({ row }) => row.original.description || "-" },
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
      const category = row.original
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <CategoryFormDialog
              category={category}
              trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Edit</DropdownMenuItem>}
            />
            <ConfirmDialog
              trigger={
                <DropdownMenuItem onSelect={(e) => e.preventDefault()} variant={category.is_active ? "destructive" : "default"}>
                  {category.is_active ? "Nonaktifkan" : "Aktifkan"}
                </DropdownMenuItem>
              }
              title={category.is_active ? "Nonaktifkan kategori?" : "Aktifkan kategori?"}
              description={`Kategori "${category.name}" akan ${category.is_active ? "dinonaktifkan" : "diaktifkan"}.`}
              destructive={category.is_active}
              onConfirm={async () => {
                const result = await toggleCategoryActive(category.id, !category.is_active)
                if (result?.error) {
                  toast.error("Gagal mengubah status", { description: result.error })
                  return
                }
                toast.success("Status kategori berhasil diubah")
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
