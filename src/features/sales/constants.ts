import type { StatusTone } from "@/components/shared/status-badge"

export type SaleStatus = "completed" | "void" | "refunded" | "partially_refunded"

export const SALE_STATUS: Record<SaleStatus, { label: string; tone: StatusTone; receipt: string | null }> = {
  completed: { label: "Selesai", tone: "success", receipt: null },
  partially_refunded: { label: "Refund Sebagian", tone: "warning", receipt: "REFUND SEBAGIAN" },
  refunded: { label: "Direfund", tone: "danger", receipt: "DIREFUND" },
  void: { label: "Void", tone: "danger", receipt: "VOID" },
}

export const SALE_STATUS_VALUES = Object.keys(SALE_STATUS) as SaleStatus[]
