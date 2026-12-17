import Link from "next/link"

import { PageHeader } from "@/components/shared/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { loadStock } from "@/features/inventory/stock-view"
import { OpnameFormDialog } from "@/features/inventory/opname-form-dialog"
import { OpnameList, type OpnameRow } from "@/features/inventory/opname-list"
import { WASTE_REASON_LABELS, type OpnameStatus, type WasteReason } from "@/features/inventory/types"
import { WasteDialog } from "@/features/inventory/waste-dialog"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { cn, one } from "@/lib/utils"
import { formatCurrency, formatDateTime, formatQuantity } from "@/lib/utils/format"

type Named = { name: string } | { name: string }[] | null
type Person = { full_name: string } | { full_name: string }[] | null
type ItemRef = { name: string; units: { code: string } | { code: string }[] | null }

type RawOpname = {
  id: string
  opname_number: string
  opname_date: string
  status: OpnameStatus
  notes: string | null
  created_at: string
  approved_at: string | null
  rejected_at: string | null
  rejection_reason: string | null
  location: Named
  creator: Person
  approver: Person
  rejecter: Person
  stock_opname_items: {
    id: string
    system_quantity: number | string
    actual_quantity: number | string
    difference_quantity: number | string
    difference_value: number | string
    adjustment_reason: string | null
    inventory_items: ItemRef | ItemRef[] | null
  }[]
}

type RawWaste = {
  id: string
  quantity: number | string
  unit_cost: number | string
  total_cost: number | string
  reason: WasteReason
  notes: string | null
  wasted_at: string
  inventory_items: ItemRef | ItemRef[] | null
  inventory_locations: Named
  recorder: Person
}

const TABS = [
  { key: "opname", label: "Stok Opname" },
  { key: "terbuang", label: "Barang Terbuang" },
] as const

export default async function StockOpnamePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const { tab: rawTab } = await searchParams
  const tab = rawTab === "terbuang" ? "terbuang" : "opname"
  const supabase = await createClient()

  const [stockData, opnamesRes, wastesRes] = await Promise.all([
    loadStock(session, [
      "whole_chicken",
      "chicken_part",
      "raw_ingredient",
      "beverage",
      "packaging",
      "finished_product",
      "operational_supply",
    ]),
    tab === "opname"
      ? supabase
          .from("stock_opnames")
          .select(
            `id, opname_number, opname_date, status, notes, created_at, approved_at, rejected_at, rejection_reason,
             location:inventory_locations(name),
             creator:profiles!stock_opnames_created_by_fkey(full_name),
             approver:profiles!stock_opnames_approved_by_fkey(full_name),
             rejecter:profiles!stock_opnames_rejected_by_fkey(full_name),
             stock_opname_items(id, system_quantity, actual_quantity, difference_quantity, difference_value,
               adjustment_reason, inventory_items(name, units(code)))`
          )
          .order("created_at", { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    tab === "terbuang"
      ? supabase
          .from("inventory_wastes")
          .select(
            `id, quantity, unit_cost, total_cost, reason, notes, wasted_at,
             inventory_items(name, units(code)), inventory_locations(name),
             recorder:profiles!inventory_wastes_recorded_by_fkey(full_name)`
          )
          .order("wasted_at", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: [], error: null }),
  ])

  const error = stockData.error ?? opnamesRes.error ?? wastesRes.error

  const opnames: OpnameRow[] = ((opnamesRes.data ?? []) as RawOpname[]).map((o) => ({
    id: o.id,
    number: o.opname_number,
    date: o.opname_date,
    status: o.status,
    location: one(o.location)?.name ?? "-",
    notes: o.notes,
    created_by: one(o.creator)?.full_name ?? null,
    created_at: o.created_at,
    decided_by: one(o.status === "rejected" ? o.rejecter : o.approver)?.full_name ?? null,
    decided_at: o.status === "rejected" ? o.rejected_at : o.approved_at,
    rejection_reason: o.rejection_reason,
    lines: (o.stock_opname_items ?? [])
      .map((l) => {
        const item = one(l.inventory_items)
        return {
          id: l.id,
          item: item?.name ?? "-",
          unit: one(item?.units ?? null)?.code ?? "",
          system: Number(l.system_quantity),
          actual: Number(l.actual_quantity),
          difference: Number(l.difference_quantity),
          value: Number(l.difference_value),
          reason: l.adjustment_reason,
        }
      })
      .sort((a, b) => Number(b.difference !== 0) - Number(a.difference !== 0) || a.item.localeCompare(b.item, "id")),
  }))

  const wastes = (wastesRes.data ?? []) as RawWaste[]
  const pending = opnames.filter((o) => o.status === "submitted").length

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stok Opname"
        description="Hitung stok fisik, setujui selisihnya, dan catat barang terbuang. Stok tidak pernah diubah tanpa catatan mutasi."
        breadcrumbs={[{ label: "Stok & Inventory", href: "/inventory" }, { label: "Stok Opname" }]}
        actions={
          <div className="flex gap-2">
            <WasteDialog locations={stockData.locations} items={stockData.items} stock={stockData.stock} />
            <OpnameFormDialog locations={stockData.locations} items={stockData.items} stock={stockData.stock} />
          </div>
        }
      />
      <nav className="flex gap-1 border-b" aria-label="Jenis catatan">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "opname" ? "/inventory/opname" : `/inventory/opname?tab=${t.key}`}
            scroll={false}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              t.key === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
            {t.key === "opname" && pending ? (
              <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-700 dark:text-amber-400">
                {pending}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat data. Pastikan migrasi terbaru (0029) sudah dijalankan, lalu muat ulang halaman.
        </p>
      ) : tab === "opname" ? (
        <OpnameList rows={opnames} />
      ) : (
        <WasteTable rows={wastes} />
      )}
    </div>
  )
}

function WasteTable({ rows }: { rows: RawWaste[] }) {
  const total = rows.reduce((s, w) => s + Number(w.total_cost), 0)
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Waktu</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Lokasi</TableHead>
              <TableHead className="text-right">Jumlah</TableHead>
              <TableHead className="text-right">Nilai</TableHead>
              <TableHead>Alasan</TableHead>
              <TableHead>Dicatat oleh</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  Belum ada barang terbuang yang dicatat.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((w) => {
                const item = one(w.inventory_items)
                return (
                  <TableRow key={w.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(w.wasted_at)}</TableCell>
                    <TableCell className="font-medium">{item?.name ?? "-"}</TableCell>
                    <TableCell className="whitespace-nowrap">{one(w.inventory_locations)?.name ?? "-"}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">
                      {formatQuantity(w.quantity, one(item?.units ?? null)?.code)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(w.total_cost)}</TableCell>
                    <TableCell>
                      <div>{WASTE_REASON_LABELS[w.reason] ?? w.reason}</div>
                      {w.notes ? <div className="text-xs text-muted-foreground">{w.notes}</div> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{one(w.recorder)?.full_name ?? "-"}</TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      {rows.length ? (
        <p className="text-right text-sm text-muted-foreground">
          {rows.length} catatan terakhir · total {formatCurrency(total)}. Rekap per periode ada di Laporan → Persediaan → Terbuang.
        </p>
      ) : null}
    </div>
  )
}
