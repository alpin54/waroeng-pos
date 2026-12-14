"use client"

import { useMemo } from "react"

import { DataTable } from "@/components/shared/data-table"
import { makeInventoryItemColumns, type InventoryItemRow } from "./columns"
import type { UnitOption } from "./item-form-dialog"

export function IngredientsTable({ items, units }: { items: InventoryItemRow[]; units: UnitOption[] }) {
  const columns = useMemo(() => makeInventoryItemColumns(units), [units])

  return <DataTable columns={columns} data={items} emptyMessage="Belum ada item inventory." />
}
