"use client"

import { Printer } from "lucide-react"
import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { Receipt, usePrintReceipt, type PaperWidth } from "@/features/pos/receipt"
import { loadSaleDetail, recordReceiptReprint, type SaleDetail } from "./actions"
import { SALE_STATUS } from "./constants"

const PAPER_KEY = "ayam-penyet-receipt-width"

type State = { saleId: string; detail: SaleDetail | null; error: string | null }

export function SaleDetailSheet({
  saleId,
  invoiceNumber,
  onClose,
}: {
  saleId: string | null
  invoiceNumber: string | null
  onClose: () => void
}) {
  const [state, setState] = useState<State | null>(null)
  // Only read inside the open sheet (client-only), so no hydration mismatch.
  const [paper, setPaper] = useState<PaperWidth>(() =>
    typeof window !== "undefined" && window.localStorage.getItem(PAPER_KEY) === "58" ? "58" : "80"
  )
  const [isPrinting, startPrint] = useTransition()
  const printer = usePrintReceipt()

  useEffect(() => {
    if (!saleId) return
    let cancelled = false
    void loadSaleDetail(saleId).then((result) => {
      if (cancelled) return
      setState(
        result.ok ? { saleId, detail: result.data, error: null } : { saleId, detail: null, error: result.error }
      )
    })
    return () => {
      cancelled = true
    }
  }, [saleId])

  // Ignore results that belong to a previously opened sale.
  const current = state && state.saleId === saleId ? state : null
  const detail = current?.detail ?? null

  function reprint() {
    if (!saleId || !detail) return
    startPrint(async () => {
      const result = await recordReceiptReprint(saleId)
      if (!result.ok) {
        toast.error("Gagal mencetak ulang", { description: result.error })
        return
      }
      printer.print({ ...detail.receipt, copyLabel: result.data.copyLabel }, paper)
    })
  }

  function choosePaper(width: PaperWidth) {
    setPaper(width)
    window.localStorage.setItem(PAPER_KEY, width)
  }

  return (
    <Sheet open={!!saleId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4">
          <SheetTitle className="font-mono text-base">{invoiceNumber}</SheetTitle>
          <SheetDescription asChild>
            <div className="flex items-center gap-2">
              {detail ? (
                <>
                  <StatusBadge tone={SALE_STATUS[detail.status].tone}>{SALE_STATUS[detail.status].label}</StatusBadge>
                  <span>{formatDateTime(detail.receipt.soldAt)}</span>
                </>
              ) : (
                <span>Memuat transaksi...</span>
              )}
            </div>
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto bg-muted/40 p-4">
          {current?.error ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              {current.error}
            </p>
          ) : !detail ? (
            <div className="mx-auto w-72 space-y-2 rounded border bg-background p-4">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="h-3 w-full" />
              ))}
            </div>
          ) : (
            <>
              {detail.refunds.length > 0 ? (
                <div className="space-y-2 rounded-lg border bg-background p-3 text-sm">
                  <p className="font-medium">Riwayat refund</p>
                  {detail.refunds.map((r) => (
                    <div key={r.refundNumber} className="flex justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs">{r.refundNumber}</p>
                        <p className="text-muted-foreground">{r.reason}</p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(r.approvedAt)}</p>
                      </div>
                      <span className="font-medium whitespace-nowrap text-destructive">-{formatCurrency(r.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {detail.orderNotes ? (
                <p className="rounded-lg border bg-background p-3 text-sm">
                  <span className="text-muted-foreground">Catatan pesanan: </span>
                  {detail.orderNotes}
                </p>
              ) : null}
              <div className="mx-auto w-fit rounded border bg-white p-3 shadow-sm">
                <Receipt data={detail.receipt} width={paper} />
              </div>
            </>
          )}
        </div>

        <div className="space-y-3 border-t p-4">
          <div className="flex items-center justify-center gap-2 text-sm">
            <span className="text-muted-foreground">Kertas</span>
            {(["58", "80"] as const).map((w) => (
              <Button key={w} size="sm" variant={paper === w ? "default" : "outline"} onClick={() => choosePaper(w)}>
                {w}mm
              </Button>
            ))}
          </div>
          <Button className="w-full" size="lg" onClick={reprint} disabled={!detail || isPrinting}>
            <Printer className="size-4" />
            {isPrinting ? "Menyiapkan..." : "Cetak Ulang Struk"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Cetak ulang ditandai “CETAK ULANG” pada struk dan dicatat di audit log.
          </p>
        </div>
        {printer.portal}
      </SheetContent>
    </Sheet>
  )
}
