export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "user.create": "Pengguna dibuat",
  "user.update": "Pengguna diubah",
  "user.role_change": "Peran pengguna diubah",
  "user.activate": "Pengguna diaktifkan",
  "user.deactivate": "Pengguna dinonaktifkan",
  "user.password_reset": "Kata sandi diatur ulang",
  "outlet.create": "Outlet ditambahkan",
  "outlet.update": "Outlet diubah",
  "outlet.activate": "Outlet diaktifkan",
  "outlet.deactivate": "Outlet dinonaktifkan",
  "settings.update": "Pengaturan sistem diubah",
  "payment_method.create": "Metode pembayaran ditambahkan",
  "payment_method.update": "Metode pembayaran diubah",
  "sale.receipt_reprint": "Struk dicetak ulang",
  "sale.refund_request": "Refund diajukan",
  "sale.refund_approve": "Refund disetujui",
  "sale.refund_reject": "Refund ditolak",
  "sale.void_request": "Void diajukan",
  "sale.void_approve": "Void disetujui",
  "sale.void_reject": "Void ditolak",
  "shift.open": "Shift dibuka",
  "shift.close": "Shift ditutup",
  "held_order.resume": "Pesanan ditahan dilanjutkan",
  "held_order.cancel": "Pesanan ditahan dibatalkan",
  "expense.create": "Pengeluaran dicatat",
  "expense.update": "Pengeluaran diubah",
  "expense.void": "Pengeluaran dibatalkan",
  "purchase.create": "Pembelian dicatat",
  "purchase.payment": "Pembayaran pembelian",
  "product.create": "Produk ditambahkan",
  "product.update": "Produk diubah",
  "recipe.save": "Resep disimpan",
  "recipe.delete": "Resep dihapus",
  "stock_transfer.create": "Transfer stok dibuat",
  "stock_transfer.dispatch": "Transfer stok dikirim",
  "stock_transfer.receive": "Transfer stok diterima",
  "stock_transfer.cancel": "Transfer stok dibatalkan",
  "stock_opname.submit": "Stok opname diajukan",
  "stock_opname.approve": "Stok opname disetujui",
  "stock_opname.reject": "Stok opname ditolak",
  "inventory.waste": "Barang terbuang dicatat",
  "inventory.opening_balance": "Saldo awal stok dicatat",
  "unit_conversion.create": "Konversi satuan ditambahkan",
  "unit_conversion.update": "Konversi satuan diubah",
  "unit_conversion.delete": "Konversi satuan dihapus",
}

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  user: "Pengguna",
  outlet: "Outlet",
  app_settings: "Pengaturan",
  payment_method: "Metode pembayaran",
  sale: "Penjualan",
  sale_refund: "Refund & void",
  cashier_shift: "Shift kasir",
  held_order: "Pesanan ditahan",
  expense: "Pengeluaran",
  purchase: "Pembelian",
  product: "Produk",
  stock_transfer: "Transfer stok",
  stock_opname: "Stok opname",
  inventory_waste: "Barang terbuang",
  opening_balance: "Saldo awal stok",
  unit_conversion: "Konversi satuan",
}

type Json = unknown

const short = (v: Json) => {
  if (v === null || v === undefined) return "-"
  const text = typeof v === "string" ? v : JSON.stringify(v)
  return text.length > 80 ? `${text.slice(0, 77)}…` : text
}

/** Top-level fields that differ between before and after, or all of after. */
export function auditChanges(before: Json, after: Json): { field: string; from: string | null; to: string }[] {
  const b = before && typeof before === "object" ? (before as Record<string, Json>) : null
  const a = after && typeof after === "object" ? (after as Record<string, Json>) : null
  if (!a) return []
  // settings.update stores { key: { before, after } }.
  const nested = Object.values(a).every((v) => v && typeof v === "object" && "after" in (v as object) && "before" in (v as object))
  if (!b && nested && Object.keys(a).length) {
    return Object.entries(a).map(([field, v]) => {
      const pair = v as { before: Json; after: Json }
      return { field, from: short(pair.before), to: short(pair.after) }
    })
  }
  return Object.keys(a)
    .filter((k) => k !== "updated_at" && k !== "created_at" && (!b || JSON.stringify(b[k]) !== JSON.stringify(a[k])))
    .map((field) => ({ field, from: b ? short(b[field]) : null, to: short(a[field]) }))
}
