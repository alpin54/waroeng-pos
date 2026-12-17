"use client"

import { Loader2, Pencil, Plus } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { StatusBadge } from "@/components/shared/status-badge"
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
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { PAYMENT_TYPES, type AppSettingsInput, type PaymentMethodInput } from "@/lib/validations/settings"
import { saveAppSettings, savePaymentMethod } from "./actions"

export function GeneralSettingsForm({ initial }: { initial: AppSettingsInput }) {
  type NumKey = "pos.max_held_orders" | "pos.service_charge_percent" | "pos.tax_percent" | "pos.cashier_max_discount_percent"
  const [form, setForm] = useState(initial)
  const [nums, setNums] = useState<Record<NumKey, string>>({
    "pos.max_held_orders": String(initial["pos.max_held_orders"]),
    "pos.service_charge_percent": String(initial["pos.service_charge_percent"]),
    "pos.tax_percent": String(initial["pos.tax_percent"]),
    "pos.cashier_max_discount_percent": String(initial["pos.cashier_max_discount_percent"]),
  })
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const toNum = (v: string) => Number(v.replace(",", ".") || 0)
  const dirty =
    form["business.name"] !== initial["business.name"] ||
    form["pos.require_open_shift"] !== initial["pos.require_open_shift"] ||
    (Object.keys(nums) as NumKey[]).some((k) => toNum(nums[k]) !== initial[k])
  const numInput = (key: NumKey, id: string, decimals: boolean) => (
    <Input
      id={id}
      inputMode={decimals ? "decimal" : "numeric"}
      className="w-28"
      value={nums[key]}
      onChange={(e) =>
        setNums((n) => ({ ...n, [key]: e.target.value.replace(decimals ? /[^\d.,]/g : /\D/g, "").slice(0, 6) }))
      }
    />
  )

  function submit() {
    setError(null)
    startTransition(async () => {
      const result = await saveAppSettings({
        ...form,
        "pos.max_held_orders": toNum(nums["pos.max_held_orders"]),
        "pos.service_charge_percent": toNum(nums["pos.service_charge_percent"]),
        "pos.tax_percent": toNum(nums["pos.tax_percent"]),
        "pos.cashier_max_discount_percent": toNum(nums["pos.cashier_max_discount_percent"]),
      })
      if (!result.ok) return setError(result.error)
      toast.success(result.data.changed ? "Pengaturan disimpan" : "Tidak ada perubahan")
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Umum & POS</CardTitle>
        <CardDescription>Berlaku untuk semua outlet. Setiap perubahan dicatat di audit log.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="business-name">Nama usaha</Label>
            <Input
              id="business-name"
              maxLength={80}
              value={form["business.name"]}
              onChange={(e) => setForm((f) => ({ ...f, "business.name": e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">Tampil di bagian atas struk.</p>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>
              <span className="font-medium">Penjualan wajib dalam shift kasir</span>
              <span className="block text-muted-foreground">
                Kasir harus membuka shift sebelum transaksi, sehingga kas bisa direkonsiliasi.
              </span>
            </span>
            <Switch
              checked={form["pos.require_open_shift"]}
              onCheckedChange={(v) => setForm((f) => ({ ...f, "pos.require_open_shift": v }))}
            />
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="max-held">Maksimum pesanan ditahan per outlet</Label>
            {numInput("pos.max_held_orders", "max-held", false)}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="service-pct">Service charge (%)</Label>
              {numInput("pos.service_charge_percent", "service-pct", true)}
              <p className="text-xs text-muted-foreground">Dari subtotal setelah diskon. 0 = tidak dipakai.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tax-pct">Pajak (%)</Label>
              {numInput("pos.tax_percent", "tax-pct", true)}
              <p className="text-xs text-muted-foreground">Dari subtotal setelah diskon + service. 0 = tidak dipakai.</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discount-cap">Diskon maksimum oleh kasir (%)</Label>
            {numInput("pos.cashier_max_discount_percent", "discount-cap", true)}
            <p className="text-xs text-muted-foreground">
              Dari total harga pesanan. Diskon di atas batas harus diproses owner atau admin. 100 = tanpa batas.
            </p>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={isPending || !dirty}>
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Simpan Pengaturan
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

type Method = PaymentMethodInput & { id: string }

export function PaymentMethodsCard({ methods }: { methods: Method[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>Metode Pembayaran</CardTitle>
          <CardDescription>
            Metode aktif tampil di POS. QRIS dan transfer dicatat manual. Jenis menentukan pengelompokan di laporan.
          </CardDescription>
        </div>
        <PaymentMethodDialog />
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Jenis</TableHead>
                <TableHead className="text-right">Urutan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {methods.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="font-medium">{m.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{m.code}</div>
                  </TableCell>
                  <TableCell>{PAYMENT_TYPE_LABELS[m.type]}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.sort_order}</TableCell>
                  <TableCell>
                    <StatusBadge tone={m.is_active ? "success" : "neutral"}>{m.is_active ? "Aktif" : "Nonaktif"}</StatusBadge>
                  </TableCell>
                  <TableCell>
                    <PaymentMethodDialog method={m} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

function PaymentMethodDialog({ method }: { method?: Method }) {
  const editing = Boolean(method)
  const empty: PaymentMethodInput = { id: null, code: "", name: "", type: "other", is_active: true, sort_order: 10 }
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<PaymentMethodInput>(method ?? empty)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function submit() {
    setError(null)
    startTransition(async () => {
      const result = await savePaymentMethod(form)
      if (!result.ok) return setError(result.error)
      toast.success(`${form.name} disimpan`)
      setOpen(false)
    })
  }

  return (
    <>
      {editing ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Ubah ${method?.name}`}>
          <Pencil className="size-4" aria-hidden />
          Ubah
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden />
          Tambah
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (isPending) return
          setOpen(o)
          if (o) {
            setForm(method ?? empty)
            setError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{editing ? `Ubah ${method?.name}` : "Tambah Metode Pembayaran"}</DialogTitle>
            <DialogDescription>
              {editing ? "Kode dan jenis tidak dapat diubah karena dipakai di riwayat transaksi." : "Contoh: OVO, GoPay, ShopeePay."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="pm-name">Nama</Label>
              <Input id="pm-name" maxLength={40} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pm-code">Kode</Label>
                <Input
                  id="pm-code"
                  maxLength={30}
                  disabled={editing}
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-type">Jenis</Label>
                <Select
                  value={form.type}
                  disabled={editing}
                  onValueChange={(v) => setForm((f) => ({ ...f, type: v as PaymentMethodInput["type"] }))}
                >
                  <SelectTrigger id="pm-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {PAYMENT_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pm-sort">Urutan</Label>
                <Input
                  id="pm-sort"
                  inputMode="numeric"
                  value={String(form.sort_order)}
                  onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value.replace(/\D/g, "").slice(0, 3) || 0) }))}
                />
              </div>
              <label className="flex h-9 items-center justify-between gap-2 rounded-md border px-3 text-sm">
                Aktif
                <Switch checked={form.is_active} onCheckedChange={(v) => setForm((f) => ({ ...f, is_active: v }))} />
              </label>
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
