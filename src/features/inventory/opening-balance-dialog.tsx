"use client"

import { Loader2, PackagePlus, Search } from "lucide-react"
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
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency } from "@/lib/utils/format"
import { parseIdNumber } from "@/lib/utils/parse-number"
import { recordOpeningBalance } from "./actions"
import type { CountableItem, ManagedLocation } from "./types"
import type { StockLookup } from "./waste-dialog"

type Entry = { quantity: string; cost: string }

const parse = parseIdNumber
const parseQty = parseIdNumber

/**
 * Starting stock for items that have no stock history at a location yet,
 * with their cost per base unit (so the first sales carry the right HPP).
 * Later corrections go through stock opname.
 */
export function OpeningBalanceDialog({
  locations,
  items,
  stock,
}: {
  locations: ManagedLocation[]
  items: CountableItem[]
  stock: StockLookup
}) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "")
  const [query, setQuery] = useState("")
  const [notes, setNotes] = useState("")
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // Items with any stock record at the location already have history.
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(
      (i) => !stock[`${locationId}:${i.id}`] && (!q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q))
    )
  }, [items, stock, locationId, query])

  const filled = Object.entries(entries).filter(([, e]) => e.quantity.trim() !== "" || e.cost.trim() !== "")
  const total = filled.reduce((s, [, e]) => {
    const q = parseQty(e.quantity)
    const c = parse(e.cost)
    return q && c && Number.isFinite(q * c) ? s + q * c : s
  }, 0)

  function setEntry(itemId: string, patch: Partial<Entry>) {
    setEntries((prev) => ({ ...prev, [itemId]: { ...(prev[itemId] ?? { quantity: "", cost: "" }), ...patch } }))
  }

  function reset() {
    setKey(crypto.randomUUID())
    setEntries({})
    setNotes("")
    setQuery("")
    setError(null)
  }

  function submit() {
    setError(null)
    if (!locationId) return setError("Pilih lokasi")
    if (filled.length === 0) return setError("Isi minimal satu item saldo awal")
    const lines: { inventory_item_id: string; quantity: number; unit_cost: number }[] = []
    for (const [id, e] of filled) {
      const name = items.find((i) => i.id === id)?.name ?? "item"
      const quantity = parseQty(e.quantity)
      const unitCost = parse(e.cost)
      if (quantity === null || !Number.isFinite(quantity) || quantity <= 0) return setError(`Jumlah ${name} harus lebih dari 0`)
      if (unitCost === null || !Number.isFinite(unitCost) || unitCost <= 0)
        return setError(`Harga pokok per satuan ${name} wajib diisi`)
      lines.push({ inventory_item_id: id, quantity, unit_cost: unitCost })
    }
    startTransition(async () => {
      const result = await recordOpeningBalance({ idempotency_key: key, location_id: locationId, notes, items: lines })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(`Saldo awal ${result.data.document_number} dicatat`, {
        description: `${lines.length} item senilai ${formatCurrency(result.data.total_value)}`,
      })
      setOpen(false)
      reset()
    })
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PackagePlus className="size-4" aria-hidden />
        Saldo Awal
      </Button>
      <Dialog open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
        <DialogContent className="flex max-h-[95dvh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Saldo Awal Stok</DialogTitle>
            <DialogDescription>
              Untuk item yang belum pernah memiliki stok di lokasi ini. Isi jumlah dalam satuan dasar dan harga pokok per
              satuan, agar HPP penjualan pertama benar. Bukan pembelian: tidak mencatat pembayaran atau pengeluaran.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor={`ob-loc-${key}`}>Lokasi</Label>
            <Select
              value={locationId}
              onValueChange={(v) => {
                setLocationId(v)
                setEntries({})
              }}
            >
              <SelectTrigger id={`ob-loc-${key}`} className="w-full">
                <SelectValue placeholder="Pilih lokasi" />
              </SelectTrigger>
              <SelectContent>
                {locations.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {locationId ? (
            <>
              <div className="relative sm:max-w-xs">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  className="pl-8"
                  placeholder="Cari item"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Cari item"
                />
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-muted">
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="w-32 text-right">Jumlah</TableHead>
                      <TableHead className="w-40 text-right">Harga pokok / satuan</TableHead>
                      <TableHead className="text-right">Nilai</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="h-20 text-center text-muted-foreground">
                          Semua item sudah memiliki riwayat stok di lokasi ini. Gunakan stok opname untuk koreksi.
                        </TableCell>
                      </TableRow>
                    ) : (
                      rows.map((item) => {
                        const entry = entries[item.id]
                        const q = entry ? parseQty(entry.quantity) : null
                        const c = entry ? parse(entry.cost) : null
                        return (
                          <TableRow key={item.id}>
                            <TableCell>
                              <div className="font-medium">{item.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {item.sku} · satuan {item.unit}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Input
                                inputMode="decimal"
                                className="text-right"
                                aria-label={`Jumlah ${item.name} (${item.unit})`}
                                value={entry?.quantity ?? ""}
                                onChange={(e) => setEntry(item.id, { quantity: e.target.value.replace(/[^\d.,]/g, "") })}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                inputMode="decimal"
                                className="text-right"
                                placeholder="Rp"
                                aria-label={`Harga pokok per ${item.unit} ${item.name}`}
                                value={entry?.cost ?? ""}
                                onChange={(e) => setEntry(item.id, { cost: e.target.value.replace(/[^\d.,]/g, "") })}
                              />
                            </TableCell>
                            <TableCell className="text-right tabular-nums whitespace-nowrap">
                              {q && c && Number.isFinite(q * c) ? formatCurrency(q * c) : "-"}
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`ob-notes-${key}`}>Catatan (opsional)</Label>
                <Textarea
                  id={`ob-notes-${key}`}
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Pilih lokasi terlebih dahulu.
            </p>
          )}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter className="items-center gap-2 sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {filled.length} item · nilai <span className="font-medium text-foreground">{formatCurrency(total)}</span>
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="button" disabled={isPending || !locationId} onClick={submit}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Simpan Saldo Awal
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
