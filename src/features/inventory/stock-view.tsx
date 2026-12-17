import "server-only"

import { PageHeader } from "@/components/shared/page-header"
import { SummaryCard } from "@/components/shared/summary-card"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatNumber, formatQuantity } from "@/lib/utils/format"
import type { SessionUser } from "@/types/auth"
import { manageableLocations } from "./locations"
import { StockTable } from "./stock-table"
import { stockTone, type CountableItem, type StockLine } from "./types"
import { OpeningBalanceDialog } from "./opening-balance-dialog"
import { WasteDialog, type StockLookup } from "./waste-dialog"

type RawItem = {
  id: string
  name: string
  sku: string
  type: string
  min_stock_threshold: number | string
  units: { code: string } | { code: string }[] | null
}

/** Loads stock for the given item types at the user's locations. */
export async function loadStock(session: SessionUser, types: string[]) {
  const supabase = await createClient()
  const locations = await manageableLocations(supabase, session)
  const locationIds = locations.map((l) => l.id)

  const [itemsRes, balancesRes] = await Promise.all([
    supabase
      .from("inventory_items")
      .select("id, name, sku, type, min_stock_threshold, units(code)")
      .eq("is_active", true)
      .in("type", types)
      .order("name"),
    locationIds.length
      ? supabase
          .from("inventory_balances")
          .select("inventory_item_id, location_id, quantity_on_hand, average_unit_cost")
          .in("location_id", locationIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  const items: (CountableItem & { min: number })[] = ((itemsRes.data ?? []) as RawItem[]).map((i) => ({
    id: i.id,
    name: i.name,
    sku: i.sku,
    type: i.type,
    unit: one(i.units)?.code ?? "",
    min: Number(i.min_stock_threshold ?? 0),
  }))
  const byId = new Map(items.map((i) => [i.id, i]))
  const locationName = new Map(locations.map((l) => [l.id, l.name]))

  const stock: StockLookup = {}
  const lines: StockLine[] = []
  for (const b of balancesRes.data ?? []) {
    const item = byId.get(b.inventory_item_id)
    if (!item) continue
    const quantity = Number(b.quantity_on_hand)
    const cost = Number(b.average_unit_cost)
    stock[`${b.location_id}:${item.id}`] = { quantity, cost }
    lines.push({
      item_id: item.id,
      item_name: item.name,
      sku: item.sku,
      type: item.type,
      unit: item.unit,
      location_id: b.location_id,
      location_name: locationName.get(b.location_id) ?? "-",
      quantity,
      average_cost: cost,
      value: Math.round(quantity * cost * 100) / 100,
      min_stock: item.min,
    })
  }
  // Items with a minimum but no stock record at an outlet still need restocking.
  for (const location of locations.filter((l) => l.type === "outlet")) {
    for (const item of items) {
      if (item.min > 0 && !stock[`${location.id}:${item.id}`]) {
        lines.push({
          item_id: item.id,
          item_name: item.name,
          sku: item.sku,
          type: item.type,
          unit: item.unit,
          location_id: location.id,
          location_name: location.name,
          quantity: 0,
          average_cost: 0,
          value: 0,
          min_stock: item.min,
        })
      }
    }
  }
  lines.sort((a, b) => a.item_name.localeCompare(b.item_name, "id") || a.location_name.localeCompare(b.location_name, "id"))

  return {
    locations,
    items: items.map((i) => ({ id: i.id, name: i.name, sku: i.sku, unit: i.unit, type: i.type })),
    stock,
    lines,
    error: itemsRes.error ?? balancesRes.error,
  }
}

export async function StockView({
  session,
  types,
  title,
  description,
  extraActions,
  pivot,
}: {
  session: SessionUser
  types: string[]
  title: string
  description: string
  extraActions?: React.ReactNode
  /** Also show an item × location quantity grid. */
  pivot?: boolean
}) {
  const { locations, items, stock, lines, error } = await loadStock(session, types)
  const value = lines.reduce((s, l) => s + l.value, 0)
  const low = lines.filter((l) => stockTone(l.quantity, l.min_stock).label === "Menipis").length
  const out = lines.filter((l) => stockTone(l.quantity, l.min_stock).label === "Habis").length

  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        description={description}
        breadcrumbs={[{ label: "Stok & Inventory", href: "/inventory" }, { label: title }]}
        actions={
          <div className="flex gap-2">
            {extraActions}
            <OpeningBalanceDialog locations={locations} items={items} stock={stock} />
            <WasteDialog locations={locations} items={items} stock={stock} />
          </div>
        }
      />
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat stok. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <SummaryCard label="Nilai stok" value={formatCurrency(value)} />
            <SummaryCard label="Menipis" value={formatNumber(low)} note="item × lokasi" />
            <SummaryCard label="Habis" value={formatNumber(out)} note="item × lokasi" />
          </div>
          {pivot && lines.length ? <StockPivot lines={lines} /> : null}
          <StockTable lines={lines} locations={locations} items={items} stock={stock} />
        </>
      )}
    </div>
  )
}

function StockPivot({ lines }: { lines: StockLine[] }) {
  const locations = [...new Map(lines.map((l) => [l.location_id, l.location_name])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1], "id")
  )
  const items = [...new Map(lines.map((l) => [l.item_id, l])).values()].sort(
    (a, b) => (a.type === "whole_chicken" ? -1 : 0) - (b.type === "whole_chicken" ? -1 : 0) || a.item_name.localeCompare(b.item_name, "id")
  )
  const qty = new Map(lines.map((l) => [`${l.location_id}:${l.item_id}`, l]))
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">Ketersediaan per lokasi</h2>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Item</TableHead>
              {locations.map(([id, name]) => (
                <TableHead key={id} className="text-right whitespace-nowrap">
                  {name}
                </TableHead>
              ))}
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const total = locations.reduce((s, [id]) => s + (qty.get(`${id}:${item.item_id}`)?.quantity ?? 0), 0)
              return (
                <TableRow key={item.item_id}>
                  <TableCell className="font-medium">{item.item_name}</TableCell>
                  {locations.map(([id]) => {
                    const line = qty.get(`${id}:${item.item_id}`)
                    const tone = line ? stockTone(line.quantity, line.min_stock).tone : "neutral"
                    return (
                      <TableCell
                        key={id}
                        className={
                          "text-right tabular-nums whitespace-nowrap " +
                          (tone === "danger" ? "text-destructive" : tone === "warning" ? "text-amber-700 dark:text-amber-400" : "")
                        }
                      >
                        {line ? formatQuantity(line.quantity, item.unit) : "-"}
                      </TableCell>
                    )
                  })}
                  <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                    {formatQuantity(total, item.unit)}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
