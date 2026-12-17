import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ResetPasswordDialog, UserFormDialog, type ManagedUser } from "@/features/settings/user-dialogs"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { formatDateTime } from "@/lib/utils/format"
import { ROLE_LABELS } from "@/types/auth"

type ListedUser = ManagedUser & { last_sign_in_at: string | null; can_manage: boolean }

export default async function UsersPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const supabase = await createClient()

  const [usersRes, outletsRes] = await Promise.all([
    supabase.rpc("list_users"),
    // RLS: owners see every outlet, admins their assigned ones (what they may grant).
    supabase.from("outlets").select("id, name, is_central_warehouse").eq("is_active", true).order("code"),
  ])
  const users = ((usersRes.data ?? []) as ListedUser[]).map((u) => ({ ...u, outlet_ids: u.outlet_ids ?? [] }))
  const outlets = outletsRes.data ?? []
  const outletName = new Map(outlets.map((o) => [o.id, o.name]))

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pengguna"
        description={
          session.profile.role === "owner"
            ? "Kelola akun owner, admin, dan kasir beserta outlet yang boleh mereka akses."
            : "Kelola akun kasir di outlet Anda. Rekan di outlet yang sama tampil tanpa bisa diubah."
        }
        breadcrumbs={[{ label: "Pengaturan" }, { label: "Pengguna" }]}
        actions={<UserFormDialog outlets={outlets} actorRole={session.profile.role} />}
      />
      {usersRes.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat pengguna. Pastikan migrasi terbaru (0030) sudah dijalankan, lalu muat ulang halaman.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Peran</TableHead>
                <TableHead>Outlet</TableHead>
                <TableHead>Login terakhir</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} className={u.is_active ? undefined : "text-muted-foreground"}>
                  <TableCell>
                    <div className="font-medium">
                      {u.full_name}
                      {u.is_self ? <span className="ml-1 text-xs text-muted-foreground">(Anda)</span> : null}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {u.email ?? "-"}
                      {u.phone ? ` · ${u.phone}` : ""}
                    </div>
                  </TableCell>
                  <TableCell>{ROLE_LABELS[u.role]}</TableCell>
                  <TableCell className="max-w-64">
                    {u.role === "owner"
                      ? "Semua outlet"
                      : u.outlet_ids.length
                        ? u.outlet_ids.map((id) => outletName.get(id) ?? "Outlet lain").join(", ")
                        : "-"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {u.last_sign_in_at ? formatDateTime(u.last_sign_in_at) : "Belum pernah"}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={u.is_active ? "success" : "neutral"}>{u.is_active ? "Aktif" : "Nonaktif"}</StatusBadge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      {u.can_manage || u.is_self ? (
                        <UserFormDialog user={u} outlets={outlets} actorRole={session.profile.role} />
                      ) : null}
                      {u.can_manage && !u.is_self ? <ResetPasswordDialog user={u} /> : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Akun yang tidak dibuat dari halaman ini tetap nonaktif sampai diaktifkan oleh owner atau admin.
      </p>
    </div>
  )
}
