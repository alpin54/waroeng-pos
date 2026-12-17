"use client"

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { SearchableSelect } from "@/components/shared/searchable-select"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
import { formatNumber } from "@/lib/utils/format"
import { deleteUnitConversion, saveUnitConversion } from "./actions"

export type Conversion = {
  id: string
  from_unit_id: string
  to_unit_id: string
  factor: number
  inventory_item_id: string | null
}
type Unit = { id: string; code: string; name: string }
type Item = { id: string; name: string; unit: string }

const ALL = "__all__"

export function ConversionsCard({ conversions, units, items }: { conversions: Conversion[]; units: Unit[]; items: Item[] }) {
  const unit = new Map(units.map((u) => [u.id, u]))
  const item = new Map(items.map((i) => [i.id, i]))
  const sorted = [...conversions].sort(
    (a, b) =>
      Number(a.inventory_item_id !== null) - Number(b.inventory_item_id !== null) ||
      (item.get(a.inventory_item_id ?? "")?.name ?? "").localeCompare(item.get(b.inventory_item_id ?? "")?.name ?? "", "id")
  )

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Konversi Satuan</CardTitle>
          <CardDescription>
            Dipakai saat pembelian dan resep memakai satuan selain satuan dasar item. Konversi khusus item (misalnya isi 1
            pack kemasan) mengalahkan konversi umum. Perubahan berlaku untuk transaksi berikutnya.
          </CardDescription>
        </div>
        <ConversionDialog units={units} items={items} />
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Konversi</TableHead>
                <TableHead>Berlaku untuk</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="h-16 text-center text-muted-foreground">
                    Belum ada konversi satuan.
                  </TableCell>
                </TableRow>
              ) : (
                sorted.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono text-sm">
                      1 {unit.get(c.from_unit_id)?.code ?? "?"} = {formatNumber(c.factor)} {unit.get(c.to_unit_id)?.code ?? "?"}
                    </TableCell>
                    <TableCell>{c.inventory_item_id ? (item.get(c.inventory_item_id)?.name ?? "Item nonaktif") : "Semua item"}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <ConversionDialog units={units} items={items} conversion={c} />
                        <ConfirmDialog
                          trigger={
                            <Button size="sm" variant="ghost" aria-label="Hapus konversi">
                              <Trash2 className="size-4" />
                            </Button>
                          }
                          title="Hapus konversi?"
                          description="Ditolak jika masih ada resep yang membutuhkan konversi ini. Riwayat stok tidak berubah."
                          confirmLabel="Hapus"
                          destructive
                          onConfirm={async () => {
                            const result = await deleteUnitConversion(c.id)
                            if (!result.ok) toast.error(result.error)
                            else toast.success("Konversi dihapus")
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

function ConversionDialog({ units, items, conversion }: { units: Unit[]; items: Item[]; conversion?: Conversion }) {
  const editing = Boolean(conversion)
  const initial = () => ({
    from: conversion?.from_unit_id ?? "",
    to: conversion?.to_unit_id ?? "",
    factor: conversion ? String(conversion.factor) : "",
    item: conversion?.inventory_item_id ?? ALL,
  })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const fromCode = units.find((u) => u.id === form.from)?.code
  const toCode = units.find((u) => u.id === form.to)?.code
  const factor = Number(form.factor.replace(",", "."))

  function submit() {
    setError(null)
    if (!form.from || !form.to) return setError("Pilih kedua satuan")
    if (form.from === form.to) return setError("Satuan asal dan tujuan tidak boleh sama")
    if (!(factor > 0)) return setError("Faktor harus lebih dari 0")
    startTransition(async () => {
      const result = await saveUnitConversion({
        id: conversion?.id ?? null,
        from_unit_id: form.from,
        to_unit_id: form.to,
        factor,
        inventory_item_id: form.item === ALL ? null : form.item,
      })
      if (!result.ok) return setError(result.error)
      toast.success("Konversi disimpan")
      setOpen(false)
    })
  }

  const unitSelect = (id: string, value: string, onChange: (v: string) => void) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder="Pilih" />
      </SelectTrigger>
      <SelectContent>
        {units.map((u) => (
          <SelectItem key={u.id} value={u.id}>
            {u.code} · {u.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <>
      {editing ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Ubah konversi">
          <Pencil className="size-4" />
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden />
          Tambah Konversi
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (isPending) return
          setOpen(o)
          if (o) {
            setForm(initial())
            setError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Ubah Konversi" : "Tambah Konversi"}</DialogTitle>
            <DialogDescription>Tulis sebagai: 1 satuan asal = faktor × satuan tujuan.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="grid grid-cols-[1fr_7rem_1fr] items-end gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="conv-from">1 satuan</Label>
                {unitSelect("conv-from", form.from, (v) => setForm((f) => ({ ...f, from: v })))}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="conv-factor">= faktor</Label>
                <Input
                  id="conv-factor"
                  inputMode="decimal"
                  value={form.factor}
                  onChange={(e) => setForm((f) => ({ ...f, factor: e.target.value.replace(/[^\d.,]/g, "") }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="conv-to">satuan</Label>
                {unitSelect("conv-to", form.to, (v) => setForm((f) => ({ ...f, to: v })))}
              </div>
            </div>
            {fromCode && toCode && factor > 0 ? (
              <p className="text-sm text-muted-foreground">
                1 {fromCode} = {formatNumber(factor)} {toCode}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="conv-item">Berlaku untuk</Label>
              <SearchableSelect
                id="conv-item"
                value={form.item}
                onChange={(v) => setForm((f) => ({ ...f, item: v }))}
                options={[
                  { value: ALL, label: "Semua item" },
                  ...items.map((i) => ({ value: i.id, label: i.name, description: `satuan dasar ${i.unit}` })),
                ]}
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
