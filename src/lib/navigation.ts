import type { AppRole } from "@/types/auth"

export type NavItem = {
  title: string
  href: string
  roles: AppRole[]
}

export type NavGroup = {
  title: string
  items: (NavItem & { children?: NavItem[] })[]
}

const ALL: AppRole[] = ["owner", "admin", "cashier"]
const MANAGERS: AppRole[] = ["owner", "admin"]

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Utama",
    items: [
      { title: "Dashboard", href: "/dashboard", roles: MANAGERS },
      { title: "POS Kasir", href: "/pos", roles: ALL },
      { title: "Riwayat Penjualan", href: "/sales/history", roles: ALL },
      { title: "Shift Kasir", href: "/sales/shifts", roles: ALL },
      { title: "Refund & Void", href: "/sales/refunds", roles: ALL },
    ],
  },
  {
    title: "Inventory",
    items: [
      {
        title: "Pembelian",
        href: "/purchases",
        roles: MANAGERS,
        children: [
          { title: "Pembelian Ayam", href: "/purchases/chicken", roles: MANAGERS },
          { title: "Pembelian Lainnya", href: "/purchases/other", roles: MANAGERS },
          { title: "Riwayat Pembelian", href: "/purchases/history", roles: MANAGERS },
          { title: "Supplier", href: "/purchases/suppliers", roles: MANAGERS },
        ],
      },
      {
        title: "Stok & Inventory",
        href: "/inventory",
        roles: MANAGERS,
        children: [
          { title: "Stok Ayam", href: "/inventory/chicken-stock", roles: MANAGERS },
          { title: "Stok Bahan Baku", href: "/inventory/ingredient-stock", roles: MANAGERS },
          { title: "Transfer Stok", href: "/inventory/transfers", roles: MANAGERS },
          { title: "Stok Opname", href: "/inventory/opname", roles: MANAGERS },
          { title: "Mutasi Stok", href: "/inventory/movements", roles: MANAGERS },
        ],
      },
      {
        title: "Produk",
        href: "/products",
        roles: MANAGERS,
        children: [
          { title: "Daftar Produk", href: "/products", roles: MANAGERS },
          { title: "Kategori Produk", href: "/products/categories", roles: MANAGERS },
          { title: "Bahan Baku", href: "/products/ingredients", roles: MANAGERS },
          { title: "Resep Produk", href: "/products/recipes", roles: MANAGERS },
          { title: "Satuan", href: "/products/units", roles: MANAGERS },
        ],
      },
    ],
  },
  {
    title: "Keuangan",
    items: [
      { title: "Pengeluaran", href: "/expenses", roles: MANAGERS },
      { title: "Laporan", href: "/reports", roles: MANAGERS },
    ],
  },
  {
    title: "Pengaturan",
    items: [
      { title: "Outlet", href: "/settings/outlets", roles: MANAGERS },
      { title: "Pengguna", href: "/settings/users", roles: MANAGERS },
      { title: "Pengaturan Sistem", href: "/settings/system", roles: ["owner"] },
      { title: "Audit Log", href: "/settings/audit-log", roles: ["owner"] },
    ],
  },
]

export function getNavForRole(role: AppRole): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    title: group.title,
    items: group.items
      .filter((item) => item.roles.includes(role))
      .map((item) => ({
        ...item,
        children: item.children?.filter((child) => child.roles.includes(role)),
      })),
  })).filter((group) => group.items.length > 0)
}
