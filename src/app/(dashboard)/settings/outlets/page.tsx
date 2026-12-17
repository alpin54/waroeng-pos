import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { OutletFormDialog } from "@/features/settings/outlet-form-dialog"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

type OutletRow = {
  id: string
  code: string
  name: string
  address: string | null
  phone: string | null
  operating_hours: string | null
  receipt_footer_message: string | null
  is_central_warehouse: boolean
  is_active: boolean
}

export default async function OutletsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const isOwner = session.profile.role === "owner"
  const supabase = await createClient()

  // RLS returns every outlet to owners and assigned outlets to admins.
  const { data, error } = await supabase
    .from("outlets")
    .select("id, code, name, address, phone, operating_hours, receipt_footer_message, is_central_warehouse, is_active")
    .order("is_active", { ascending: false })
    .order("is_central_warehouse")
    .order("code")
  const outlets = (data ?? []) as OutletRow[]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Outlet"
        description={
          isOwner
            ? "Kelola outlet penjualan dan gudang pusat. Setiap outlet punya stok dan transaksi sendiri."
            : "Ubah detail outlet yang ditugaskan kepada Anda. Menambah atau menonaktifkan outlet hanya oleh owner."
        }
        breadcrumbs={[{ label: "Pengaturan" }, { label: "Outlet" }]}
        actions={isOwner ? <OutletFormDialog isOwner /> : null}
      />
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat outlet. Muat ulang halaman atau hubungi admin jika masalah berlanjut.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Kode</TableHead>
                <TableHead>Nama</TableHead>
                <TableHead>Alamat</TableHead>
                <TableHead>Telepon</TableHead>
                <TableHead>Jam operasional</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {outlets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    Belum ada outlet yang bisa Anda kelola.
                  </TableCell>
                </TableRow>
              ) : (
                outlets.map((o) => (
                  <TableRow key={o.id} className={o.is_active ? undefined : "text-muted-foreground"}>
                    <TableCell className="font-mono text-sm">{o.code}</TableCell>
                    <TableCell>
                      <div className="font-medium">{o.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {o.is_central_warehouse ? "Gudang pusat" : "Outlet penjualan"}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-64 truncate" title={o.address ?? undefined}>
                      {o.address ?? "-"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{o.phone ?? "-"}</TableCell>
                    <TableCell className="whitespace-nowrap">{o.operating_hours ?? "-"}</TableCell>
                    <TableCell>
                      <StatusBadge tone={o.is_active ? "success" : "neutral"}>{o.is_active ? "Aktif" : "Nonaktif"}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      <OutletFormDialog
                        isOwner={isOwner}
                        outlet={{
                          id: o.id,
                          code: o.code,
                          name: o.name,
                          address: o.address ?? "",
                          phone: o.phone ?? "",
                          operating_hours: o.operating_hours ?? "",
                          receipt_footer_message: o.receipt_footer_message ?? "",
                          is_central_warehouse: o.is_central_warehouse,
                          is_active: o.is_active,
                        }}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
