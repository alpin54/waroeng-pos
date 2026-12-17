import { Plus } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { ConversionsCard, type Conversion } from "@/features/units/conversions-card"
import { UnitFormDialog } from "@/features/units/unit-form-dialog"
import { one } from "@/lib/utils"

export default async function UnitsPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const { data: units, error } = await supabase.from("units").select("id, code, name, is_base_unit").order("code")

  const [conversionsRes, itemsRes] = await Promise.all([
    supabase.from("unit_conversions").select("id, from_unit_id, to_unit_id, factor, inventory_item_id"),
    supabase.from("inventory_items").select("id, name, units(code)").eq("is_active", true).order("name"),
  ])
  const conversions: Conversion[] = (conversionsRes.data ?? []).map((c) => ({
    id: c.id,
    from_unit_id: c.from_unit_id,
    to_unit_id: c.to_unit_id,
    factor: Number(c.factor),
    inventory_item_id: (c as { inventory_item_id?: string | null }).inventory_item_id ?? null,
  }))
  const items = ((itemsRes.data ?? []) as { id: string; name: string; units: { code: string } | { code: string }[] | null }[]).map(
    (i) => ({ id: i.id, name: i.name, unit: one(i.units)?.code ?? "" })
  )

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
        <p className="text-sm text-destructive">Gagal memuat data satuan. Muat ulang halaman.</p>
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

      <ConversionsCard conversions={conversions} units={units ?? []} items={items} />
    </div>
  )
}
