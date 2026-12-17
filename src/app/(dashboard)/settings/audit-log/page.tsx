import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ParamSelect } from "@/features/inventory/param-select"
import { ReportFilters } from "@/features/reports/report-filters"
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, auditChanges } from "@/features/settings/audit"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { dayRangeToInstants, jakartaDay, parseDayRange } from "@/lib/utils/date-range"
import { formatDateTime } from "@/lib/utils/format"

const PAGE_SIZE = 50

type SearchParams = { from?: string; to?: string; entity?: string; actor?: string; page?: string }

type RawLog = {
  id: string
  action: string
  entity_type: string
  entity_id: string | null
  before_data: unknown
  after_data: unknown
  created_at: string
  actor: { full_name: string } | { full_name: string }[] | null
  outlet: { name: string } | { name: string }[] | null
}

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getSessionUser()
  assertRole(session, ["owner"])
  const params = await searchParams
  const supabase = await createClient()

  const range = params.from || params.to ? parseDayRange(params.from, params.to) : { from: jakartaDay(-6), to: jakartaDay() }
  const { start, end } = dayRangeToInstants(range)
  const entity = params.entity && params.entity in AUDIT_ENTITY_LABELS ? params.entity : null
  const page = Math.max(1, Math.floor(Number(params.page) || 1))

  const { data: people } = await supabase.from("profiles").select("id, full_name").order("full_name")
  const actor = people?.some((p) => p.id === params.actor) ? params.actor! : null

  let query = supabase
    .from("audit_logs")
    .select(
      `id, action, entity_type, entity_id, before_data, after_data, created_at,
       actor:profiles!audit_logs_actor_id_fkey(full_name), outlet:outlets(name)`,
      { count: "exact" }
    )
    .gte("created_at", start)
    .lt("created_at", end)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (entity) query = query.eq("entity_type", entity)
  if (actor) query = query.eq("actor_id", actor)
  const { data, count, error } = await query

  const rows = (data ?? []) as unknown as RawLog[]
  const total = count ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pageHref = (p: number) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...params, page: p > 1 ? String(p) : undefined })) if (v) next.set(k, v)
    return `/settings/audit-log?${next.toString()}`
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit Log"
        description="Jejak tindakan sensitif: pengguna, outlet, pengaturan, refund/void, koreksi stok, dan pembayaran. Catatan tidak dapat diubah."
        breadcrumbs={[{ label: "Pengaturan" }, { label: "Audit Log" }]}
      />
      <ReportFilters range={range} outlets={[]} outlet={null} allLabel="">
        <ParamSelect
          param="entity"
          value={entity}
          allLabel="Semua jenis"
          label="Jenis"
          options={Object.entries(AUDIT_ENTITY_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <ParamSelect
          param="actor"
          value={actor}
          allLabel="Semua pengguna"
          label="Pengguna"
          searchable
          className="h-8 w-56"
          options={(people ?? []).map((p) => ({ value: p.id, label: p.full_name }))}
        />
      </ReportFilters>

      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat audit log. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Pengguna</TableHead>
                  <TableHead>Tindakan</TableHead>
                  <TableHead>Outlet</TableHead>
                  <TableHead>Rincian</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      Tidak ada catatan pada periode dan filter ini.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((log) => {
                    const changes = auditChanges(log.before_data, log.after_data)
                    return (
                      <TableRow key={log.id} className="align-top">
                        <TableCell className="whitespace-nowrap">{formatDateTime(log.created_at)}</TableCell>
                        <TableCell className="whitespace-nowrap">{one(log.actor)?.full_name ?? "Sistem"}</TableCell>
                        <TableCell>
                          <div className="font-medium">{AUDIT_ACTION_LABELS[log.action] ?? log.action}</div>
                          <div className="text-xs text-muted-foreground">
                            {AUDIT_ENTITY_LABELS[log.entity_type] ?? log.entity_type}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{one(log.outlet)?.name ?? "-"}</TableCell>
                        <TableCell className="max-w-xl">
                          {changes.length ? (
                            <ul className="space-y-0.5 text-xs">
                              {changes.slice(0, 8).map((c) => (
                                <li key={c.field} className="break-words">
                                  <span className="font-mono text-muted-foreground">{c.field}</span>{" "}
                                  {c.from !== null ? (
                                    <>
                                      <span className="line-through decoration-muted-foreground/60">{c.from}</span> →{" "}
                                    </>
                                  ) : null}
                                  <span>{c.to}</span>
                                </li>
                              ))}
                              {changes.length > 8 ? (
                                <li className="text-muted-foreground">+{changes.length - 8} kolom lain</li>
                              ) : null}
                            </ul>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {total} catatan{total > PAGE_SIZE ? ` · halaman ${page} dari ${pages}` : ""}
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
