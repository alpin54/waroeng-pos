export type ShiftFigures = {
  status: "open" | "closed"
  opened_at: string
  closed_at: string | null
  transactions: number
  gross_sales: number
  by_payment_method: Record<string, number>
  opening_cash: number
  // Hidden from cashiers while the shift is open (blind count).
  cash_sales?: number
  cash_refunds?: number
  expected_cash?: number
  // Present once closed.
  closing_cash?: number
  cash_difference?: number
}

export type CloseShiftResult = {
  expected_cash: number
  closing_cash: number
  cash_difference: number
  transactions: number
  gross_sales: number
}

export type OpenShiftInfo = {
  id: string
  outletId: string
  outletName: string
  openingCash: number
  openedAt: string
}
