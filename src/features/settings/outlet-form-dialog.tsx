"use client"

import { Loader2, Pencil, Plus } from "lucide-react"
import { useState, useTransition } from "react"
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
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { OutletFormInput } from "@/lib/validations/settings"
import { saveOutlet } from "./actions"

const EMPTY: OutletFormInput = {
  id: null,
  code: "",
  name: "",
  address: "",
  phone: "",
  operating_hours: "",
  receipt_footer_message: "",
  is_central_warehouse: false,
  is_active: true,
}

export function OutletFormDialog({ outlet, isOwner }: { outlet?: OutletFormInput; isOwner: boolean }) {
  const editing = Boolean(outlet?.id)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<OutletFormInput>(outlet ?? EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const set = <K extends keyof OutletFormInput>(key: K, value: OutletFormInput[K]) => setForm((f) => ({ ...f, [key]: value }))

  function submit() {
    setError(null)
    startTransition(async () => {
      const result = await saveOutlet(form)
      if (!result.ok) return setError(result.error)
      toast.success(result.data.created ? `${form.name} ditambahkan` : `${form.name} disimpan`)
      setOpen(false)
      if (!editing) setForm(EMPTY)
    })
  }

  return (
    <>
      {editing ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Ubah ${outlet?.name}`}>
          <Pencil className="size-4" aria-hidden />
          Ubah
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden />
          Tambah Outlet
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (isPending) return
          setOpen(o)
          if (o) {
            setForm(outlet ?? EMPTY)
            setError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? `Ubah ${outlet?.name}` : "Tambah Outlet"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Perubahan nama, alamat, dan pesan struk berlaku untuk transaksi berikutnya."
                : "Lokasi stok untuk outlet ini dibuat otomatis."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
              <div className="space-y-1.5">
                <Label htmlFor="outlet-code">Kode</Label>
                <Input
                  id="outlet-code"
                  value={form.code}
                  maxLength={12}
                  disabled={!isOwner}
                  onChange={(e) => set("code", e.target.value.toUpperCase())}
                  autoFocus={!editing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="outlet-name">Nama</Label>
                <Input id="outlet-name" value={form.name} maxLength={100} onChange={(e) => set("name", e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="outlet-address">Alamat</Label>
              <Textarea
                id="outlet-address"
                rows={2}
                maxLength={300}
                value={form.address}
                onChange={(e) => set("address", e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="outlet-phone">Telepon</Label>
                <Input
                  id="outlet-phone"
                  inputMode="tel"
                  maxLength={30}
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="outlet-hours">Jam operasional</Label>
                <Input
                  id="outlet-hours"
                  placeholder="10.00–22.00"
                  maxLength={100}
                  value={form.operating_hours}
                  onChange={(e) => set("operating_hours", e.target.value)}
                />
              </div>
            </div>
            {!form.is_central_warehouse ? (
              <div className="space-y-1.5">
                <Label htmlFor="outlet-footer">Pesan di bawah struk</Label>
                <Input
                  id="outlet-footer"
                  placeholder="Terima kasih atas kunjungan Anda"
                  maxLength={200}
                  value={form.receipt_footer_message}
                  onChange={(e) => set("receipt_footer_message", e.target.value)}
                />
              </div>
            ) : null}
            {isOwner ? (
              <div className="space-y-3 rounded-lg border p-3">
                {!editing ? (
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium">Gudang pusat</span>
                      <span className="block text-muted-foreground">Tempat stok pusat, tanpa penjualan. Tidak bisa diubah nanti.</span>
                    </span>
                    <Switch checked={form.is_central_warehouse} onCheckedChange={(v) => set("is_central_warehouse", v)} />
                  </label>
                ) : null}
                {editing ? (
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium">Aktif</span>
                      <span className="block text-muted-foreground">
                        Menonaktifkan butuh stok kosong, tanpa shift terbuka, transfer, atau opname yang tertunda.
                      </span>
                    </span>
                    <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
                  </label>
                ) : null}
              </div>
            ) : null}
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
