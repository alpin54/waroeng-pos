"use client"

import { Printer, Undo2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { Receipt, usePrintReceipt, type PaperWidth } from "@/features/pos/receipt"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { loadSaleDetail, recordReceiptReprint, type SaleDetail } from "./actions"
import { REFUND_KIND_LABEL, REFUND_STATUS, SALE_STATUS } from "./constants"
import { RefundDecision } from "./refund-decision"
import { RefundRequestDialog } from "./refund-request-dialog"

const PAPER_KEY = "ayam-penyet-receipt-width"

type State = { saleId: string; detail: SaleDetail | null; error: string | null }

export function SaleDetailSheet({
  saleId,
  invoiceNumber,
  canApprove,
  onClose,
}: {
  saleId: string | null
  invoiceNumber: string | null
  canApprove: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const [state, setState] = useState<State | null>(null)
  const [version, setVersion] = useState(0)
  const [refunding, setRefunding] = useState(false)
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
  }, [saleId, version])

  function refresh() {
    setVersion((v) => v + 1)
    router.refresh()
  }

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
                <div className="space-y-3 rounded-lg border bg-background p-3 text-sm">
                  <p className="font-medium">Refund &amp; void</p>
                  {detail.refunds.map((r) => (
                    <div key={r.id} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
                      <div className="flex justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs">{r.refundNumber}</span>
                            <StatusBadge tone={REFUND_STATUS[r.status].tone}>{REFUND_STATUS[r.status].label}</StatusBadge>
                          </p>
                          <p>{r.reason}</p>
                          <p className="text-xs text-muted-foreground">
                            {REFUND_KIND_LABEL[r.kind]} · {PAYMENT_TYPE_LABELS[r.method]} · diajukan {r.requestedBy},{" "}
                            {formatDateTime(r.createdAt)}
                          </p>
                          {r.rejectionReason ? (
                            <p className="text-xs text-muted-foreground">Ditolak: {r.rejectionReason}</p>
                          ) : null}
                        </div>
                        <span
                          className={
                            r.status === "approved"
                              ? "font-medium whitespace-nowrap text-destructive"
                              : "whitespace-nowrap text-muted-foreground"
                          }
                        >
                          -{formatCurrency(r.amount)}
                        </span>
                      </div>
                      {r.status === "pending" && canApprove ? (
                        <RefundDecision
                          refundId={r.id}
                          refundNumber={r.refundNumber}
                          amount={r.amount}
                          methodLabel={PAYMENT_TYPE_LABELS[r.method]}
                          onDone={refresh}
                        />
                      ) : null}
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
          {detail && (detail.status === "completed" || detail.status === "partially_refunded") &&
          detail.items.some((i) => i.refundable > 0) ? (
            <Button variant="outline" className="w-full" onClick={() => setRefunding(true)}>
              <Undo2 className="size-4" aria-hidden />
              {canApprove ? "Refund / Void" : "Ajukan Refund / Void"}
            </Button>
          ) : null}
        </div>
        {printer.portal}
        {detail && saleId && refunding ? (
          <RefundRequestDialog
            saleId={saleId}
            invoiceNumber={invoiceNumber ?? ""}
            detail={detail}
            canApprove={canApprove}
            open
            onOpenChange={setRefunding}
            onDone={refresh}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
