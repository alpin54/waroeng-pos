"use client"

import { Ban, MoreHorizontal, Pencil, Receipt } from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { AttachmentButton } from "@/features/attachments/attachment-button"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDate } from "@/lib/utils/format"
import { voidExpense } from "./actions"
import { EditExpenseDialog } from "./expense-form-dialog"
import { EXPENSE_PAYMENT_LABELS, EXPENSE_STATUS, type ExpenseCategoryOption, type ExpenseRow } from "./types"

export function ExpensesTable({
  rows,
  categories,
  page,
  pageCount,
  total,
}: {
  rows: ExpenseRow[]
  categories: ExpenseCategoryOption[]
  page: number
  pageCount: number
  total: number
}) {
  const pathname = usePathname()
  const params = useSearchParams()
  const [editing, setEditing] = useState<ExpenseRow | null>(null)
  const [voiding, setVoiding] = useState<ExpenseRow | null>(null)
  const [reason, setReason] = useState("")
  const [isPending, startTransition] = useTransition()

  const pageHref = (target: number) => {
    const next = new URLSearchParams(params.toString())
    if (target <= 1) next.delete("page")
    else next.set("page", String(target))
    return `${pathname}?${next.toString()}`
  }

  function confirmVoid() {
    if (!voiding) return
    const target = voiding
    startTransition(async () => {
      const result = await voidExpense(target.id, reason)
      if (!result.ok) {
        toast.error("Gagal membatalkan", { description: result.error })
        return
      }
      toast.success("Pengeluaran dibatalkan", {
        description: target.paymentMethod === "cash" ? "Kas keluar sudah dibalik di buku kas." : undefined,
      })
      setVoiding(null)
      setReason("")
    })
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Tanggal</TableHead>
              <TableHead>Lokasi</TableHead>
              <TableHead>Kategori</TableHead>
              <TableHead>Deskripsi</TableHead>
              <TableHead>Pembayaran</TableHead>
              <TableHead className="text-right">Jumlah</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-20">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-40 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Receipt className="size-8" aria-hidden />
                    Tidak ada pengeluaran pada periode dan filter ini.
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((e) => {
                const isVoid = e.status === "void"
                return (
                  <TableRow key={e.id} className={cn(isVoid && "text-muted-foreground")}>
                    <TableCell className="whitespace-nowrap">{formatDate(e.date)}</TableCell>
                    <TableCell className="whitespace-nowrap">{e.locationName}</TableCell>
                    <TableCell className="whitespace-nowrap">{e.categoryName}</TableCell>
                    <TableCell className="min-w-48">
                      <p className={cn(isVoid && "line-through")}>{e.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {[e.referenceNumber, `oleh ${e.createdBy}`].filter(Boolean).join(" · ")}
                      </p>
                      {e.notes ? <p className="text-xs text-muted-foreground">{e.notes}</p> : null}
                      {isVoid && e.voidReason ? (
                        <p className="text-xs text-destructive">
                          Dibatalkan{e.voidedBy ? ` oleh ${e.voidedBy}` : ""}: {e.voidReason}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{EXPENSE_PAYMENT_LABELS[e.paymentMethod]}</TableCell>
                    <TableCell className={cn("text-right tabular-nums whitespace-nowrap", isVoid && "line-through")}>
                      {formatCurrency(e.amount)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={EXPENSE_STATUS[e.status].tone}>{EXPENSE_STATUS[e.status].label}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <AttachmentButton entity="expense" id={e.id} hasAttachment={e.hasAttachment} label={e.description} />
                        {isVoid ? null : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi ${e.description}`}>
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setEditing(e)}>
                                <Pencil className="size-4" />
                                Ubah keterangan
                              </DropdownMenuItem>
                              <DropdownMenuItem variant="destructive" onSelect={() => setVoiding(e)}>
                                <Ban className="size-4" />
                                Batalkan
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Halaman {page} dari {pageCount} · {total} pengeluaran
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
              {page > 1 ? <Link href={pageHref(page - 1)} scroll={false}>Sebelumnya</Link> : <span>Sebelumnya</span>}
            </Button>
            <Button variant="outline" size="sm" asChild={page < pageCount} disabled={page >= pageCount}>
              {page < pageCount ? (
                <Link href={pageHref(page + 1)} scroll={false}>
                  Berikutnya
                </Link>
              ) : (
                <span>Berikutnya</span>
              )}
            </Button>
          </div>
        </div>
      ) : null}

      <EditExpenseDialog expense={editing} categories={categories} onOpenChange={(open) => !open && setEditing(null)} />

      <Dialog open={!!voiding} onOpenChange={(open) => !open && !isPending && setVoiding(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Batalkan pengeluaran?</DialogTitle>
            <DialogDescription>
              {voiding ? `${voiding.description} · ${formatCurrency(voiding.amount)}. ` : ""}
              Pengeluaran tidak dihapus, tetapi ditandai dibatalkan dan tidak dihitung di laporan.
              {voiding?.paymentMethod === "cash" ? " Kas keluarnya dibalik di buku kas." : ""} Tindakan ini tidak dapat
              diurungkan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="expense-void-reason">Alasan</Label>
            <Textarea
              id="expense-void-reason"
              rows={2}
              maxLength={300}
              placeholder="Contoh: salah nominal, dicatat ulang"
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={isPending} onClick={() => setVoiding(null)}>
              Kembali
            </Button>
            <Button variant="destructive" disabled={isPending || reason.trim().length < 3} onClick={confirmVoid}>
              Batalkan Pengeluaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
