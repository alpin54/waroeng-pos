"use client"

import { Eye, EyeOff, KeyRound, Loader2, Pencil, UserPlus } from "lucide-react"
import { useState, useTransition } from "react"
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
import { Switch } from "@/components/ui/switch"
import { ROLE_LABELS, type AppRole } from "@/types/auth"
import { createUser, resetUserPassword, updateUser } from "./actions"

export type ManagedUser = {
  id: string
  full_name: string
  phone: string | null
  role: AppRole
  is_active: boolean
  email: string | null
  outlet_ids: string[]
  is_self: boolean
}

type OutletOption = { id: string; name: string; is_central_warehouse: boolean }

function PasswordInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        autoComplete="new-password"
        minLength={8}
        maxLength={72}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="pr-10"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-0 right-0 h-full"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </Button>
    </div>
  )
}

export function UserFormDialog({
  user,
  outlets,
  actorRole,
}: {
  user?: ManagedUser
  outlets: OutletOption[]
  actorRole: AppRole
}) {
  const editing = Boolean(user)
  const self = user?.is_self ?? false
  const roles: AppRole[] = actorRole === "owner" ? ["owner", "admin", "cashier"] : ["cashier"]
  const initial = () => ({
    full_name: user?.full_name ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? ("cashier" as AppRole),
    is_active: user?.is_active ?? true,
    outlet_ids: user?.outlet_ids ?? (outlets.length === 1 ? [outlets[0].id] : []),
    email: "",
    password: "",
  })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const set = <K extends keyof ReturnType<typeof initial>>(key: K, value: ReturnType<typeof initial>[K]) =>
    setForm((f) => ({ ...f, [key]: value }))
  // Owners see every outlet anyway; the list matters for admins and cashiers.
  const showOutlets = form.role !== "owner"
  const lockAccess = self

  function toggleOutlet(id: string, on: boolean) {
    set("outlet_ids", on ? [...form.outlet_ids, id] : form.outlet_ids.filter((x) => x !== id))
  }

  function submit() {
    setError(null)
    const outlet_ids = form.role === "owner" ? [] : form.outlet_ids
    startTransition(async () => {
      const result = editing
        ? await updateUser({
            id: user!.id,
            full_name: form.full_name,
            phone: form.phone,
            role: form.role,
            is_active: form.is_active,
            outlet_ids: self ? user!.outlet_ids : outlet_ids,
          })
        : await createUser({
            full_name: form.full_name,
            phone: form.phone,
            role: form.role,
            outlet_ids,
            email: form.email,
            password: form.password,
          })
      if (!result.ok) return setError(result.error)
      toast.success(editing ? `${form.full_name} disimpan` : `Akun ${form.full_name} dibuat`, {
        description: editing ? undefined : "Berikan email dan kata sandi awal kepada pengguna.",
      })
      setOpen(false)
    })
  }

  return (
    <>
      {editing ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Ubah ${user?.full_name}`}>
          <Pencil className="size-4" aria-hidden />
          Ubah
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <UserPlus className="size-4" aria-hidden />
          Tambah Pengguna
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
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? `Ubah ${user?.full_name}` : "Tambah Pengguna"}</DialogTitle>
            <DialogDescription>
              {self
                ? "Anda dapat mengubah nama dan telepon akun sendiri. Peran, status, dan outlet diatur oleh owner."
                : actorRole === "admin"
                  ? "Admin dapat mengelola akun kasir di outlet yang ditugaskan kepada Anda."
                  : "Kasir hanya bisa membuka outlet yang ditugaskan."}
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
                <Label htmlFor="user-name">Nama lengkap</Label>
                <Input id="user-name" maxLength={100} value={form.full_name} onChange={(e) => set("full_name", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="user-phone">Telepon (opsional)</Label>
                <Input
                  id="user-phone"
                  inputMode="tel"
                  maxLength={30}
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                />
              </div>
            </div>
            {!editing ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="user-email">Email</Label>
                  <Input
                    id="user-email"
                    type="email"
                    autoComplete="off"
                    maxLength={200}
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="user-password">Kata sandi awal</Label>
                  <PasswordInput id="user-password" value={form.password} onChange={(v) => set("password", v)} />
                  <p className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Email: {user?.email ?? "-"}</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="user-role">Peran</Label>
                <Select value={form.role} onValueChange={(v) => set("role", v as AppRole)} disabled={lockAccess || roles.length === 1}>
                  <SelectTrigger id="user-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(roles.includes(form.role) ? roles : [form.role, ...roles]).map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {editing ? (
                <label className="flex items-center justify-between gap-3 rounded-lg border px-3 text-sm">
                  <span>
                    <span className="font-medium">Aktif</span>
                    <span className="block text-xs text-muted-foreground">Nonaktif = tidak bisa login</span>
                  </span>
                  <Switch checked={form.is_active} disabled={lockAccess} onCheckedChange={(v) => set("is_active", v)} />
                </label>
              ) : null}
            </div>
            {showOutlets ? (
              <fieldset className="space-y-2" disabled={lockAccess}>
                <legend className="text-sm font-medium">Outlet</legend>
                {outlets.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Belum ada outlet aktif.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {outlets.map((o) => (
                      <label key={o.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <Checkbox
                          checked={form.outlet_ids.includes(o.id)}
                          disabled={lockAccess}
                          onCheckedChange={(v) => toggleOutlet(o.id, v === true)}
                        />
                        <span>
                          {o.name}
                          {o.is_central_warehouse ? <span className="text-muted-foreground"> · gudang</span> : null}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            ) : (
              <p className="text-sm text-muted-foreground">Owner dapat mengakses semua outlet.</p>
            )}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Simpan" : "Buat Akun"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ResetPasswordDialog({ user }: { user: ManagedUser }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function submit() {
    setError(null)
    if (password.length < 8) return setError("Kata sandi minimal 8 karakter")
    startTransition(async () => {
      const result = await resetUserPassword({ id: user.id, password })
      if (!result.ok) return setError(result.error)
      toast.success(`Kata sandi ${user.full_name} diperbarui`)
      setOpen(false)
      setPassword("")
    })
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Atur ulang kata sandi ${user.full_name}`}>
        <KeyRound className="size-4" aria-hidden />
        Sandi
      </Button>
      <Dialog open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Atur ulang kata sandi</DialogTitle>
            <DialogDescription>
              Kata sandi baru untuk {user.full_name}. Sampaikan langsung kepada pengguna; tindakan ini dicatat di audit log.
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
              <Label htmlFor={`reset-${user.id}`}>Kata sandi baru</Label>
              <PasswordInput id={`reset-${user.id}`} value={password} onChange={setPassword} />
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
