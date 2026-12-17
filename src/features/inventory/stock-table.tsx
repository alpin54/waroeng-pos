"use client"

import { Search } from "lucide-react"
import { useMemo, useState } from "react"

import { StatusBadge } from "@/components/shared/status-badge"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { INVENTORY_ITEM_TYPE_LABELS } from "@/lib/validations/inventory-item"
import { formatCurrency, formatQuantity } from "@/lib/utils/format"
import { stockTone, type CountableItem, type ManagedLocation, type StockLine } from "./types"
import { WasteDialog, type StockLookup } from "./waste-dialog"

type Filter = "all" | "low" | "out"

export function StockTable({
  lines,
  locations,
  items,
  stock,
}: {
  lines: StockLine[]
  locations: ManagedLocation[]
  items: CountableItem[]
  stock: StockLookup
}) {
  const [query, setQuery] = useState("")
  const [location, setLocation] = useState("all")
  const [filter, setFilter] = useState<Filter>("all")

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return lines.filter((l) => {
      if (location !== "all" && l.location_id !== location) return false
      if (q && !l.item_name.toLowerCase().includes(q) && !l.sku.toLowerCase().includes(q)) return false
      const tone = stockTone(l.quantity, l.min_stock).label
      if (filter === "low") return tone !== "Aman"
      if (filter === "out") return tone === "Habis"
      return true
    })
  }, [lines, query, location, filter])

  const total = visible.reduce((s, l) => s + l.value, 0)

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative sm:max-w-xs sm:flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            className="pl-8"
            placeholder="Cari item atau SKU"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Cari item"
          />
        </div>
        {locations.length > 1 ? (
          <Select value={location} onValueChange={setLocation}>
            <SelectTrigger className="sm:w-56" aria-label="Lokasi">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua lokasi</SelectItem>
              {locations.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <SelectTrigger className="sm:w-44" aria-label="Status stok">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="low">Menipis & habis</SelectItem>
            <SelectItem value="out">Habis</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="sticky top-0 bg-muted/50">
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead>Lokasi</TableHead>
              <TableHead className="text-right">Stok</TableHead>
              <TableHead className="text-right">Minimum</TableHead>
              <TableHead className="text-right">HPP rata-rata</TableHead>
              <TableHead className="text-right">Nilai</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                  {lines.length === 0 ? "Belum ada stok. Stok bertambah lewat pembelian atau transfer." : "Tidak ada item yang cocok."}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((l) => {
                const status = stockTone(l.quantity, l.min_stock)
                return (
                  <TableRow key={`${l.location_id}:${l.item_id}`}>
                    <TableCell>
                      <div className="font-medium">{l.item_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {l.sku} · {INVENTORY_ITEM_TYPE_LABELS[l.type as keyof typeof INVENTORY_ITEM_TYPE_LABELS] ?? l.type}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{l.location_name}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                      {formatQuantity(l.quantity, l.unit)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                      {l.min_stock > 0 ? formatQuantity(l.min_stock, l.unit) : "-"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(l.average_cost)}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(l.value)}</TableCell>
                    <TableCell>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      {l.quantity > 0 ? (
                        <WasteDialog
                          compact
                          locations={locations}
                          items={items}
                          stock={stock}
                          defaultLocationId={l.location_id}
                          defaultItemId={l.item_id}
                        />
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-right text-sm text-muted-foreground">
        {visible.length} baris · nilai {formatCurrency(total)}
      </p>
    </div>
  )
}
