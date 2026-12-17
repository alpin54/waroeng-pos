"use client"

import { Loader2, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { SearchableSelect } from "@/components/shared/searchable-select"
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
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency, formatQuantity } from "@/lib/utils/format"
import { recordInventoryWaste } from "./actions"
import { WASTE_REASONS, WASTE_REASON_LABELS, type CountableItem, type ManagedLocation, type WasteReason } from "./types"

/** quantity and average cost keyed by `${location_id}:${item_id}` */
export type StockLookup = Record<string, { quantity: number; cost: number }>

export function WasteDialog({
  locations,
  items,
  stock,
  defaultLocationId,
  defaultItemId,
  compact,
}: {
  locations: ManagedLocation[]
  items: CountableItem[]
  stock: StockLookup
  defaultLocationId?: string
  defaultItemId?: string
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [locationId, setLocationId] = useState(defaultLocationId ?? (locations.length === 1 ? locations[0].id : ""))
  const [itemId, setItemId] = useState(defaultItemId ?? "")
  const [quantity, setQuantity] = useState("")
  const [reason, setReason] = useState<WasteReason | "">("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const item = items.find((i) => i.id === itemId)
  const onHand = stock[`${locationId}:${itemId}`]
  const qty = Number(quantity.replace(",", "."))
  const estimate = onHand && qty > 0 ? qty * onHand.cost : 0
  const reasons = WASTE_REASONS.filter((r) =>
    item?.type === "whole_chicken" || item?.type === "chicken_part" ? r !== "bahan_baku_rusak" : !r.startsWith("ayam_")
  )

  function reset() {
    setKey(crypto.randomUUID())
    setQuantity("")
    setReason("")
    setNotes("")
    setError(null)
    if (!defaultItemId) setItemId("")
  }

  function submit() {
    setError(null)
    if (!locationId) return setError("Pilih lokasi")
    if (!itemId) return setError("Pilih item")
    if (!(qty > 0)) return setError("Jumlah harus lebih dari 0")
    if (!onHand || qty > onHand.quantity) return setError(`Melebihi stok tersedia (${formatQuantity(onHand?.quantity ?? 0, item?.unit)})`)
    if (!reason) return setError("Pilih alasan")
    if (reason === "lainnya" && !notes.trim()) return setError("Keterangan wajib diisi untuk alasan Lainnya")
    startTransition(async () => {
      const result = await recordInventoryWaste({
        idempotency_key: key,
        location_id: locationId,
        inventory_item_id: itemId,
        quantity: qty,
        reason,
        notes,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(`${item?.name ?? "Item"} dicatat terbuang`, {
        description: `${formatQuantity(qty, item?.unit)} · ${formatCurrency(result.data.total_cost)}`,
      })
      setOpen(false)
      reset()
    })
  }

  return (
    <>
      {compact ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Catat terbuang ${item?.name ?? ""}`}>
          <Trash2 className="size-4" aria-hidden />
          Terbuang
        </Button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Trash2 className="size-4" aria-hidden />
          Catat Terbuang
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Catat Barang Terbuang</DialogTitle>
            <DialogDescription>
              Stok langsung berkurang dan dicatat sebagai kerugian persediaan sebesar HPP rata-rata saat ini.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`waste-loc-${key}`}>Lokasi</Label>
                <Select value={locationId} onValueChange={setLocationId} disabled={Boolean(defaultLocationId)}>
                  <SelectTrigger id={`waste-loc-${key}`} className="w-full">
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
                <Label htmlFor={`waste-item-${key}`}>Item</Label>
                <SearchableSelect
                  id={`waste-item-${key}`}
                  value={itemId}
                  onChange={(v) => {
                    setItemId(v)
                    setReason("")
                  }}
                  disabled={Boolean(defaultItemId)}
                  placeholder="Pilih item"
                  options={items.map((i) => ({
                    value: i.id,
                    label: i.name,
                    description: `${formatQuantity(stock[`${locationId}:${i.id}`]?.quantity ?? 0, i.unit)} tersedia`,
                    disabled: !(stock[`${locationId}:${i.id}`]?.quantity > 0),
                  }))}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`waste-qty-${key}`}>Jumlah{item ? ` (${item.unit})` : ""}</Label>
                <Input
                  id={`waste-qty-${key}`}
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value.replace(/[^\d.,]/g, ""))}
                  autoFocus={Boolean(defaultItemId)}
                />
                {onHand ? (
                  <p className="text-xs text-muted-foreground">
                    Tersedia {formatQuantity(onHand.quantity, item?.unit)}
                    {estimate > 0 ? ` · nilai ${formatCurrency(estimate)}` : ""}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`waste-reason-${key}`}>Alasan</Label>
                <Select value={reason} onValueChange={(v) => setReason(v as WasteReason)}>
                  <SelectTrigger id={`waste-reason-${key}`} className="w-full">
                    <SelectValue placeholder="Pilih alasan" />
                  </SelectTrigger>
                  <SelectContent>
                    {reasons.map((r) => (
                      <SelectItem key={r} value={r}>
                        {WASTE_REASON_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`waste-notes-${key}`}>Keterangan{reason === "lainnya" ? "" : " (opsional)"}</Label>
              <Textarea
                id={`waste-notes-${key}`}
                rows={2}
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" variant="destructive" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Catat Terbuang
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
