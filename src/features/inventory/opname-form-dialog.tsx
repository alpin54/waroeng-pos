"use client"

import { ClipboardList, Loader2, Search } from "lucide-react"
import { useMemo, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { cn } from "@/lib/utils"
import { formatCurrency, formatQuantity, todayInJakarta } from "@/lib/utils/format"
import { submitStockOpname } from "./actions"
import type { CountableItem, ManagedLocation } from "./types"
import type { StockLookup } from "./waste-dialog"

type Entry = { actual: string; reason: string }

const parse = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")))

export function OpnameFormDialog({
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
  const [date, setDate] = useState(todayInJakarta())
  const [notes, setNotes] = useState("")
  const [showAll, setShowAll] = useState(false)
  const [query, setQuery] = useState("")
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const system = (itemId: string) => stock[`${locationId}:${itemId}`]?.quantity ?? 0
  const cost = (itemId: string) => stock[`${locationId}:${itemId}`]?.cost ?? 0

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(
      (i) =>
        (showAll || stock[`${locationId}:${i.id}`] || entries[i.id]) &&
        (!q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q))
    )
  }, [items, showAll, stock, locationId, entries, query])

  const counted = Object.entries(entries).filter(([, e]) => parse(e.actual) !== null)
  const diffs = counted.filter(([id, e]) => parse(e.actual)! !== system(id))
  const diffValue = diffs.reduce((s, [id, e]) => s + (parse(e.actual)! - system(id)) * cost(id), 0)

  function setEntry(itemId: string, patch: Partial<Entry>) {
    setEntries((prev) => ({ ...prev, [itemId]: { ...(prev[itemId] ?? { actual: "", reason: "" }), ...patch } }))
  }

  function fillSystem() {
    setEntries((prev) => {
      const next = { ...prev }
      for (const row of rows) {
        if (!next[row.id] || next[row.id].actual.trim() === "") {
          next[row.id] = { actual: String(system(row.id)), reason: next[row.id]?.reason ?? "" }
        }
      }
      return next
    })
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
    if (counted.length === 0) return setError("Isi jumlah fisik minimal satu item")
    for (const [id, e] of counted) {
      const value = parse(e.actual)!
      const name = items.find((i) => i.id === id)?.name ?? "item"
      if (!Number.isFinite(value) || value < 0) return setError(`Jumlah fisik ${name} tidak valid`)
      if (value !== system(id) && !e.reason.trim()) return setError(`Alasan selisih ${name} wajib diisi`)
    }
    startTransition(async () => {
      const result = await submitStockOpname({
        idempotency_key: key,
        location_id: locationId,
        opname_date: date,
        notes,
        items: counted.map(([id, e]) => ({
          inventory_item_id: id,
          actual_quantity: parse(e.actual)!,
          reason: e.reason,
        })),
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(`Stok opname ${result.data.opname_number} diajukan`, {
        description: "Stok berubah setelah opname disetujui.",
      })
      setOpen(false)
      reset()
    })
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <ClipboardList className="size-4" aria-hidden />
        Buat Stok Opname
      </Button>
      <Dialog open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
        <DialogContent className="flex max-h-[95dvh] flex-col sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Stok Opname</DialogTitle>
            <DialogDescription>
              Isi jumlah fisik item yang dihitung. Item yang dikosongkan tidak ikut opname. Stok sistem dicatat saat
              diajukan; stok baru berubah setelah disetujui.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor={`opname-loc-${key}`}>Lokasi</Label>
              <Select
                value={locationId}
                onValueChange={(v) => {
                  setLocationId(v)
                  setEntries({})
                }}
              >
                <SelectTrigger id={`opname-loc-${key}`} className="w-full">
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
            <div className="space-y-1.5">
              <Label htmlFor={`opname-date-${key}`}>Tanggal</Label>
              <Input
                id={`opname-date-${key}`}
                type="date"
                max={todayInJakarta()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          {locationId ? (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative sm:max-w-xs sm:flex-1">
                  <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    className="pl-8"
                    placeholder="Cari item"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Cari item"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={showAll} onCheckedChange={(v) => setShowAll(v === true)} />
                  Tampilkan item tanpa stok
                </label>
                <Button type="button" variant="outline" size="sm" className="sm:ml-auto" onClick={fillSystem}>
                  Isi kosong = stok sistem
                </Button>
              </div>

              <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-muted">
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Sistem</TableHead>
                      <TableHead className="w-32 text-right">Fisik</TableHead>
                      <TableHead className="text-right">Selisih</TableHead>
                      <TableHead className="min-w-48">Alasan selisih</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                          Tidak ada item. Centang &quot;Tampilkan item tanpa stok&quot; untuk menghitung item baru.
                        </TableCell>
                      </TableRow>
                    ) : (
                      rows.map((item) => {
                        const entry = entries[item.id]
                        const actual = entry ? parse(entry.actual) : null
                        const diff = actual === null || !Number.isFinite(actual) ? null : actual - system(item.id)
                        return (
                          <TableRow key={item.id}>
                            <TableCell>
                              <div className="font-medium">{item.name}</div>
                              <div className="text-xs text-muted-foreground">{item.sku}</div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums whitespace-nowrap">
                              {formatQuantity(system(item.id), item.unit)}
                            </TableCell>
                            <TableCell>
                              <Input
                                inputMode="decimal"
                                className="text-right"
                                aria-label={`Jumlah fisik ${item.name}`}
                                value={entry?.actual ?? ""}
                                onChange={(e) => setEntry(item.id, { actual: e.target.value.replace(/[^\d.,]/g, "") })}
                              />
                            </TableCell>
                            <TableCell
                              className={cn(
                                "text-right tabular-nums whitespace-nowrap",
                                diff !== null && diff < 0 && "text-destructive",
                                diff !== null && diff > 0 && "text-green-700 dark:text-green-400"
                              )}
                            >
                              {diff === null ? "-" : `${diff > 0 ? "+" : ""}${formatQuantity(diff, item.unit)}`}
                            </TableCell>
                            <TableCell>
                              {diff !== null && diff !== 0 ? (
                                <Input
                                  aria-label={`Alasan selisih ${item.name}`}
                                  placeholder="Wajib diisi"
                                  maxLength={300}
                                  value={entry?.reason ?? ""}
                                  onChange={(e) => setEntry(item.id, { reason: e.target.value })}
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

              <div className="space-y-1.5">
                <Label htmlFor={`opname-notes-${key}`}>Catatan (opsional)</Label>
                <Textarea
                  id={`opname-notes-${key}`}
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Pilih lokasi untuk mulai menghitung.
            </p>
          )}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter className="items-center gap-2 sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {counted.length} item dihitung · {diffs.length} selisih · perkiraan nilai{" "}
              <span className={cn("font-medium", diffValue < 0 ? "text-destructive" : "text-foreground")}>
                {formatCurrency(diffValue)}
              </span>
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="button" disabled={isPending || !locationId} onClick={submit}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Ajukan Opname
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
