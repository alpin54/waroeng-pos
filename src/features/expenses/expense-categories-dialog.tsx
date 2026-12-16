"use client"

import { Check, Loader2, Pencil, Plus, Tags, X } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { saveExpenseCategory } from "./actions"
import type { ExpenseCategoryOption } from "./types"

/** Add, rename and (de)activate expense categories. Categories are never deleted. */
export function ExpenseCategoriesDialog({ categories }: { categories: ExpenseCategoryOption[] }) {
  const [newName, setNewName] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState("")
  const [isPending, startTransition] = useTransition()

  function save(input: { id: string | null; name: string; is_active: boolean }, done?: () => void) {
    startTransition(async () => {
      const result = await saveExpenseCategory(input)
      if (!result.ok) {
        toast.error("Kategori gagal disimpan", { description: result.error })
        return
      }
      done?.()
    })
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tags className="size-4" />
          Kategori
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kategori Pengeluaran</DialogTitle>
          <DialogDescription>
            Kategori tidak dapat dihapus karena dipakai di riwayat. Nonaktifkan agar tidak muncul saat mencatat pengeluaran baru.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (newName.trim().length < 2) return
            save({ id: null, name: newName.trim(), is_active: true }, () => {
              toast.success("Kategori ditambahkan")
              setNewName("")
            })
          }}
        >
          <Input
            placeholder="Nama kategori baru"
            maxLength={60}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-label="Nama kategori baru"
          />
          <Button type="submit" disabled={isPending || newName.trim().length < 2}>
            <Plus className="size-4" />
            Tambah
          </Button>
        </form>

        <ul className="divide-y rounded-lg border">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-2 p-2">
              {editingId === c.id ? (
                <form
                  className="flex flex-1 gap-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    save({ id: c.id, name: editName.trim(), is_active: c.isActive }, () => setEditingId(null))
                  }}
                >
                  <Input
                    className="h-8"
                    autoFocus
                    maxLength={60}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    aria-label={`Nama baru untuk ${c.name}`}
                  />
                  <Button type="submit" size="icon" className="size-8" disabled={isPending} aria-label="Simpan">
                    {isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="Batal"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm", !c.isActive && "text-muted-foreground line-through")}>{c.name}</p>
                    {!c.isActive ? <p className="text-xs text-muted-foreground">Nonaktif</p> : null}
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label={`Ubah nama ${c.name}`}
                    onClick={() => {
                      setEditingId(c.id)
                      setEditName(c.name)
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Switch
                    checked={c.isActive}
                    disabled={isPending}
                    aria-label={`${c.isActive ? "Nonaktifkan" : "Aktifkan"} ${c.name}`}
                    onCheckedChange={(checked) => save({ id: c.id, name: c.name, is_active: checked })}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
