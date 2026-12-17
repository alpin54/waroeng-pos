import type { StatusTone } from "@/components/shared/status-badge"

export type ExpensePaymentMethod = "cash" | "bank_transfer" | "qris" | "debit" | "other"
export type ExpenseStatus = "posted" | "void"

export const EXPENSE_PAYMENT_LABELS: Record<ExpensePaymentMethod, string> = {
  cash: "Tunai",
  bank_transfer: "Transfer Bank",
  qris: "QRIS",
  debit: "Debit",
  other: "Lainnya",
}

export const EXPENSE_STATUS: Record<ExpenseStatus, { label: string; tone: StatusTone }> = {
  posted: { label: "Tercatat", tone: "success" },
  void: { label: "Dibatalkan", tone: "neutral" },
}

export type ExpenseCategoryOption = { id: string; name: string; isActive: boolean }

export type ExpenseRow = {
  id: string
  date: string
  locationName: string
  categoryId: string
  categoryName: string
  description: string
  amount: number
  paymentMethod: ExpensePaymentMethod
  referenceNumber: string | null
  notes: string | null
  status: ExpenseStatus
  createdBy: string
  voidReason: string | null
  voidedBy: string | null
  hasAttachment: boolean
}

export type ExpenseSummary = {
  total: number
  count: number
  cashTotal: number
  byCategory: { category: string; total: number }[]
}
