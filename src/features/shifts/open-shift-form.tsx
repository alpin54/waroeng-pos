"use client"

import { Loader2, LockOpen } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { CurrencyInput } from "@/components/shared/currency-input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { openShift } from "./actions"

export function OpenShiftCard({ outletId, outletName }: { outletId: string; outletName: string }) {
  const router = useRouter()
  const [cash, setCash] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (isPending) return
    if (cash === "") {
      setError("Isi modal awal kas (boleh 0).")
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await openShift({ outletId, openingCash: Number(cash), notes })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success("Shift dibuka. Selamat bertugas!")
      router.refresh()
    })
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <LockOpen className="size-5" aria-hidden />
        </div>
        <CardTitle>Buka Shift Kasir</CardTitle>
        <CardDescription>
          {outletName}. Hitung uang di laci kas, lalu isi sebagai modal awal sebelum mulai bertransaksi.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="opening-cash">Modal Awal Kas</Label>
            <CurrencyInput
              id="opening-cash"
              className="h-11 text-base"
              placeholder="0"
              value={cash}
              onValueChange={setCash}
              aria-invalid={!!error}
              aria-describedby={error ? "open-shift-error" : undefined}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="opening-notes">Catatan (opsional)</Label>
            <Textarea id="opening-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {error ? (
            <p id="open-shift-error" className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="h-11 w-full" disabled={isPending}>
            {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            Buka Shift
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
