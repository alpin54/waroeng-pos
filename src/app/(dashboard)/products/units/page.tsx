import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { UnitFormDialog } from "@/features/units/unit-form-dialog"

export default async function UnitsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { data: units, error } = await supabase.from("units").select("id, code, name, is_base_unit").order("code")

  const { data: conversions } = await supabase
    .from("unit_conversions")
    .select("id, factor, from_unit:units!unit_conversions_from_unit_id_fkey(code), to_unit:units!unit_conversions_to_unit_id_fkey(code)")

  return (
    <div className="space-y-6">
      <PageHeader
        title="Satuan"
        description="Kelola satuan dasar dan konversi antar satuan"
        breadcrumbs={[{ label: "Produk", href: "/products" }, { label: "Satuan" }]}
        actions={
          <UnitFormDialog
            trigger={
              <Button>
                <Plus className="size-4" />
                Tambah Satuan
              </Button>
            }
          />
        }
      />

      {error ? (
        <p className="text-sm text-destructive">Gagal memuat data satuan: {error.message}</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Daftar Satuan</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead>Tipe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(units ?? []).map((unit) => (
                  <TableRow key={unit.id}>
                    <TableCell className="font-mono">{unit.code}</TableCell>
                    <TableCell>{unit.name}</TableCell>
                    <TableCell>
                      <Badge variant={unit.is_base_unit ? "default" : "secondary"}>
                        {unit.is_base_unit ? "Satuan Dasar" : "Satuan Turunan"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Konversi Satuan</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dari</TableHead>
                <TableHead>Ke</TableHead>
                <TableHead>Faktor Konversi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(conversions ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="h-16 text-center text-muted-foreground">
                    Belum ada konversi satuan.
                  </TableCell>
                </TableRow>
              ) : (
                (conversions ?? []).map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono">{String(c.from_unit?.[0]?.code ?? "-")}</TableCell>
                    <TableCell className="font-mono">{String(c.to_unit?.[0]?.code ?? "-")}</TableCell>
                    <TableCell>1 = {c.factor}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
