import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { manageableLocations } from "@/features/inventory/locations"
import { ParamSelect } from "@/features/inventory/param-select"
import { MOVEMENT_TYPES, MOVEMENT_TYPE_LABELS, type MovementType } from "@/features/inventory/types"
import { ReportFilters } from "@/features/reports/report-filters"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { cn, one } from "@/lib/utils"
import { dayRangeToInstants, jakartaDay, parseDayRange } from "@/lib/utils/date-range"
import { formatCurrency, formatDateTime, formatQuantity } from "@/lib/utils/format"

const PAGE_SIZE = 50

type SearchParams = { from?: string; to?: string; location?: string; type?: string; item?: string; page?: string }

type RawMovement = {
  id: string
  movement_type: MovementType
  quantity: number | string
  unit_cost: number | string
  total_cost: number | string
  reference_type: string | null
  notes: string | null
  created_at: string
  inventory_items: { name: string; units: { code: string } | { code: string }[] | null } | null
  inventory_locations: { name: string } | null
  creator: { full_name: string } | { full_name: string }[] | null
}

export default async function StockMovementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const params = await searchParams
  const supabase = await createClient()

  const range = params.from || params.to ? parseDayRange(params.from, params.to) : { from: jakartaDay(-6), to: jakartaDay() }
  const { start, end } = dayRangeToInstants(range)
  const locations = await manageableLocations(supabase, session)
  const location = locations.some((l) => l.id === params.location) ? params.location! : null
  const type = (MOVEMENT_TYPES as readonly string[]).includes(params.type ?? "") ? (params.type as MovementType) : null
  const page = Math.max(1, Math.floor(Number(params.page) || 1))

  const itemsRes = await supabase.from("inventory_items").select("id, name").eq("is_active", true).order("name")
  const items = itemsRes.data ?? []
  const item = items.some((i) => i.id === params.item) ? params.item! : null

  let query = supabase
    .from("inventory_movements")
    .select(
      `id, movement_type, quantity, unit_cost, total_cost, reference_type, notes, created_at,
       inventory_items(name, units(code)), inventory_locations(name),
       creator:profiles!inventory_movements_created_by_fkey(full_name)`,
      { count: "exact" }
    )
    .gte("created_at", start)
    .lt("created_at", end)
    .in("location_id", location ? [location] : locations.map((l) => l.id))
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (type) query = query.eq("movement_type", type)
  if (item) query = query.eq("inventory_item_id", item)
  const { data, count, error } = locations.length
    ? await query
    : { data: [], count: 0, error: null }

  const rows = (data ?? []) as unknown as RawMovement[]
  const total = count ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pageHref = (p: number) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...params, page: p > 1 ? String(p) : undefined })) if (v) next.set(k, v)
    return `/inventory/movements?${next.toString()}`
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Mutasi Stok"
        description="Setiap perubahan stok tercatat di sini: pembelian, pemotongan, penjualan, transfer, opname, dan barang terbuang."
        breadcrumbs={[{ label: "Stok & Inventory", href: "/inventory" }, { label: "Mutasi Stok" }]}
      />
      <ReportFilters range={range} outlets={[]} outlet={null} allLabel="">
        {locations.length > 1 ? (
          <ParamSelect
            param="location"
            value={location}
            allLabel="Semua lokasi"
            label="Lokasi"
            options={locations.map((l) => ({ value: l.id, label: l.name }))}
          />
        ) : null}
        <ParamSelect
          param="type"
          value={type}
          allLabel="Semua jenis"
          label="Jenis mutasi"
          options={MOVEMENT_TYPES.map((t) => ({ value: t, label: MOVEMENT_TYPE_LABELS[t] }))}
        />
        <ParamSelect
          param="item"
          value={item}
          allLabel="Semua item"
          label="Item"
          searchable
          className="h-8 w-56"
          options={items.map((i) => ({ value: i.id, label: i.name }))}
        />
      </ReportFilters>

      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat mutasi stok. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Lokasi</TableHead>
                  <TableHead>Jenis</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead className="text-right">Harga satuan</TableHead>
                  <TableHead className="text-right">Nilai</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead>Oleh</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                      Tidak ada mutasi pada periode dan filter ini.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((m) => {
                    const qty = Number(m.quantity)
                    const itemRef = one(m.inventory_items)
                    return (
                      <TableRow key={m.id}>
                        <TableCell className="whitespace-nowrap">{formatDateTime(m.created_at)}</TableCell>
                        <TableCell className="font-medium">{itemRef?.name ?? "-"}</TableCell>
                        <TableCell className="whitespace-nowrap">{one(m.inventory_locations)?.name ?? "-"}</TableCell>
                        <TableCell className="whitespace-nowrap">{MOVEMENT_TYPE_LABELS[m.movement_type] ?? m.movement_type}</TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-medium tabular-nums whitespace-nowrap",
                            qty < 0 ? "text-destructive" : "text-green-700 dark:text-green-400"
                          )}
                        >
                          {qty > 0 ? "+" : ""}
                          {formatQuantity(qty, one(itemRef?.units ?? null)?.code)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(m.unit_cost)}</TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(m.total_cost)}</TableCell>
                        <TableCell className="max-w-72 truncate text-muted-foreground" title={m.notes ?? undefined}>
                          {m.notes ?? "-"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{one(m.creator)?.full_name ?? "-"}</TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {total} mutasi{total > PAGE_SIZE ? ` · halaman ${page} dari ${pages}` : ""}. Rekap awal–akhir per item ada di
              Laporan → Persediaan → Mutasi.
            </span>
            {pages > 1 ? (
              <div className="flex gap-1">
                <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
                  {page > 1 ? (
                    <Link href={pageHref(page - 1)} aria-label="Halaman sebelumnya">
                      <ChevronLeft className="size-4" />
                    </Link>
                  ) : (
                    <ChevronLeft className="size-4" />
                  )}
                </Button>
                <Button variant="outline" size="sm" asChild={page < pages} disabled={page >= pages}>
                  {page < pages ? (
                    <Link href={pageHref(page + 1)} aria-label="Halaman berikutnya">
                      <ChevronRight className="size-4" />
                    </Link>
                  ) : (
                    <ChevronRight className="size-4" />
                  )}
                </Button>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
