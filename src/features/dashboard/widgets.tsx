import { AlertTriangle, ArrowRight, Clock, Package, Truck } from "lucide-react"
import Link from "next/link"

import { StatusBadge } from "@/components/shared/status-badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PAYMENT_STATUS, type PaymentStatus } from "@/features/purchases/constants"
import { SALE_STATUS, type SaleStatus } from "@/features/sales/constants"
import { TRANSFER_STATUS } from "@/features/stock-transfer/types"
import { formatCurrency, formatDate, formatDateTime, formatNumber } from "@/lib/utils/format"

export type DashboardSnapshot = {
  low_stock: { item: string; location: string; quantity: number; threshold: number; unit: string }[]
  low_stock_count: number
  chicken_stock: { location: string; item: string; type: "whole_chicken" | "chicken_part"; quantity: number }[]
  pending_transfers: {
    id: string
    number: string
    status: "draft" | "in_transit"
    date: string
    from: string
    to: string
  }[]
  pending_transfer_count: number
  open_shifts: { outlet: string; cashier: string; opened_at: string; opening_cash: number }[]
  recent_sales: {
    id: string
    invoice: string
    outlet: string
    cashier: string
    total: number
    status: SaleStatus
    sold_at: string
  }[]
  recent_purchases: {
    id: string
    invoice: string
    supplier: string
    location: string
    total: number
    date: string
    payment_status: PaymentStatus
    is_chicken: boolean
  }[]
}

function Widget({
  title,
  href,
  linkLabel = "Lihat semua",
  icon,
  children,
}: {
  title: string
  href?: string
  linkLabel?: string
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          {icon}
          {title}
        </CardTitle>
        {href ? (
          <Link
            href={href}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            {linkLabel}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
}

export function RecentSales({ rows, showOutlet }: { rows: DashboardSnapshot["recent_sales"]; showOutlet: boolean }) {
  return (
    <Widget title="Penjualan Terbaru" href="/sales/history">
      {rows.length === 0 ? (
        <Empty>Belum ada penjualan.</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{s.invoice}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatDateTime(s.sold_at)} · {showOutlet ? `${s.outlet} · ` : ""}
                  {s.cashier}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="tabular-nums">{formatCurrency(s.total)}</span>
                {s.status !== "completed" ? (
                  <StatusBadge tone={SALE_STATUS[s.status].tone}>{SALE_STATUS[s.status].label}</StatusBadge>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}

export function RecentPurchases({ rows }: { rows: DashboardSnapshot["recent_purchases"] }) {
  return (
    <Widget title="Pembelian Terbaru" href="/purchases/history">
      {rows.length === 0 ? (
        <Empty>Belum ada pembelian.</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {p.supplier}
                  {p.is_chicken ? <span className="text-muted-foreground"> · Ayam</span> : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatDate(p.date)} · {p.invoice} · {p.location}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="tabular-nums">{formatCurrency(p.total)}</span>
                <StatusBadge tone={PAYMENT_STATUS[p.payment_status].tone}>
                  {PAYMENT_STATUS[p.payment_status].label}
                </StatusBadge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}

export function LowStock({ rows, total }: { rows: DashboardSnapshot["low_stock"]; total: number }) {
  return (
    <Widget
      title={total ? `Stok Menipis (${formatNumber(total)})` : "Stok Menipis"}
      href="/inventory/ingredient-stock"
      icon={total ? <AlertTriangle className="size-4 text-amber-600" aria-label="Peringatan" /> : null}
    >
      {rows.length === 0 ? (
        <Empty>Semua stok di atas batas minimum.</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={`${r.location}-${r.item}`} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{r.item}</p>
                <p className="truncate text-xs text-muted-foreground">{r.location}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className={Number(r.quantity) <= 0 ? "font-medium text-destructive" : "tabular-nums"}>
                  {Number(r.quantity) <= 0 ? "Habis" : `${formatNumber(Number(r.quantity))} ${r.unit}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  min. {formatNumber(Number(r.threshold))} {r.unit}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}

export function ChickenStock({ rows }: { rows: DashboardSnapshot["chicken_stock"] }) {
  const locations = [...new Set(rows.map((r) => r.location))]
  const items = [...new Map(rows.map((r) => [r.item, r.type])).entries()]
  const qty = (location: string, item: string) =>
    Number(rows.find((r) => r.location === location && r.item === item)?.quantity ?? 0)

  return (
    <Widget title="Stok Ayam per Lokasi" href="/inventory/chicken-stock" icon={<Package className="size-4" aria-hidden />}>
      {rows.length === 0 ? (
        <Empty>Belum ada item ayam aktif.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Bagian</th>
                {locations.map((l) => (
                  <th key={l} className="py-2 pl-3 text-right font-medium whitespace-nowrap">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map(([item, type]) => (
                <tr key={item}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {item}
                    {type === "whole_chicken" ? <span className="text-xs text-muted-foreground"> (utuh)</span> : null}
                  </td>
                  {locations.map((l) => {
                    const v = qty(l, item)
                    return (
                      <td
                        key={l}
                        className={`py-1.5 pl-3 text-right tabular-nums ${v <= 0 ? "text-muted-foreground" : ""}`}
                      >
                        {formatNumber(v)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Widget>
  )
}

export function PendingTransfers({ rows, total }: { rows: DashboardSnapshot["pending_transfers"]; total: number }) {
  return (
    <Widget
      title={total ? `Transfer Tertunda (${formatNumber(total)})` : "Transfer Tertunda"}
      href="/inventory/transfers"
      icon={<Truck className="size-4" aria-hidden />}
    >
      {rows.length === 0 ? (
        <Empty>Tidak ada transfer yang menunggu.</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{t.number}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {t.from} → {t.to} · {formatDate(t.date)}
                </p>
              </div>
              <StatusBadge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</StatusBadge>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}

export function OpenShifts({ rows }: { rows: DashboardSnapshot["open_shifts"] }) {
  return (
    <Widget title="Shift Kasir Aktif" href="/sales/shifts" icon={<Clock className="size-4" aria-hidden />}>
      {rows.length === 0 ? (
        <Empty>Tidak ada shift yang sedang dibuka.</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((s) => (
            <li key={`${s.outlet}-${s.cashier}-${s.opened_at}`} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{s.cashier}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.outlet} · sejak {formatDateTime(s.opened_at)}
                </p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">Modal {formatCurrency(s.opening_cash)}</span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  )
}
