import type { StatusTone } from "@/components/shared/status-badge"

export type SaleStatus = "completed" | "void" | "refunded" | "partially_refunded"

export const SALE_STATUS: Record<SaleStatus, { label: string; tone: StatusTone; receipt: string | null }> = {
  completed: { label: "Selesai", tone: "success", receipt: null },
  partially_refunded: { label: "Refund Sebagian", tone: "warning", receipt: "REFUND SEBAGIAN" },
  refunded: { label: "Direfund", tone: "danger", receipt: "DIREFUND" },
  void: { label: "Void", tone: "danger", receipt: "VOID" },
}

export const SALE_STATUS_VALUES = Object.keys(SALE_STATUS) as SaleStatus[]

export type RefundStatus = "pending" | "approved" | "rejected"
export type RefundKind = "refund" | "void"

export const REFUND_STATUS: Record<RefundStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Menunggu Persetujuan", tone: "warning" },
  approved: { label: "Disetujui", tone: "success" },
  rejected: { label: "Ditolak", tone: "neutral" },
}

export const REFUND_KIND_LABEL: Record<RefundKind, string> = { refund: "Refund", void: "Void" }
