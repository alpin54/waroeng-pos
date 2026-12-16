"use client"

import { Clock, Lock } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { CloseShiftDialog } from "./close-shift-dialog"
import type { OpenShiftInfo } from "./types"

/** Compact open-shift indicator for the POS header, with the close action. */
export function ShiftBar({ shift }: { shift: OpenShiftInfo }) {
  const router = useRouter()
  const [closing, setClosing] = useState(false)

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <Clock className="size-4" aria-hidden />
        Shift sejak {formatDateTime(shift.openedAt)} · Modal {formatCurrency(shift.openingCash)}
      </span>
      <Button variant="outline" size="sm" onClick={() => setClosing(true)}>
        <Lock className="size-4" aria-hidden />
        Tutup Shift
      </Button>
      <CloseShiftDialog
        shiftId={shift.id}
        open={closing}
        onOpenChange={setClosing}
        subtitle={shift.outletName}
        onClosed={() => router.refresh()}
      />
    </div>
  )
}
