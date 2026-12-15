export const PAYMENT_STATUS = {
  unpaid: { label: "Belum Bayar", tone: "danger" },
  partial: { label: "Sebagian", tone: "warning" },
  paid: { label: "Lunas", tone: "success" },
} as const

export type PaymentStatus = keyof typeof PAYMENT_STATUS
