import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
import { OtherPurchaseCreateButton } from "@/features/other-purchases/other-purchase-create-button"
import { formatCurrency, formatDate } from "@/lib/utils/format"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge, badgeVariants } from "@/components/ui/badge"
import type { VariantProps } from "class-variance-authority"

type BadgeVariant = VariantProps<typeof badgeVariants>["variant"]

const PAYMENT_STATUS_LABELS: Record<string, { label: string; variant: BadgeVariant }> = {
  unpaid: { label: "Belum Dibayar", variant: "secondary" },
  partial: { label: "Sebagian Dibayar", variant: "default" },
  paid: { label: "Lunas", variant: "default" },
}

export default async function OtherPurchasesPage() {
  await getSessionUser()
  const supabase = await createClient()

  // Fetch data for form
  const [
    { data: suppliers },
    { data: locations },
    { data: inventoryItems },
    { data: units },
    { data: purchases },
  ] = await Promise.all([
    supabase.from("suppliers").select("id, name").eq("active", true).order("name"),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("active", true)
      .order("name"),
    supabase
      .from("inventory_items")
      .select("id, name, base_unit_id")
      .eq("active", true)
      .neq("type", "whole_chicken")
      .neq("type", "chicken_part")
      .order("name"),
    supabase.from("units").select("id, code").order("code"),
    supabase
      .from("purchases")
      .select(
        `
        id,
        invoice_number,
        purchase_date,
        total_cost,
        payment_status,
        supplier:suppliers(name),
        purchase_items (
          id,
          quantity,
          unit_id,
          unit_price,
          discount,
          inventory_item:inventory_items(name)
        )
      `
      )
      .eq("purchase_type", "other")
      .order("purchase_date", { ascending: false })
      .limit(50),
  ])

  const normalizedPurchases = (purchases ?? []).map(
    (p: any) => {
      const supplier = Array.isArray(p.supplier) ? p.supplier[0] : p.supplier
      const purchaseItems = Array.isArray(p.purchase_items) ? p.purchase_items : [p.purchase_items]
      return { ...p, supplier, purchase_items: purchaseItems }
    }
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pembelian Lainnya"
        description="Kelola pembelian bahan baku, bumbu, kemasan, dan item lainnya"
      />

      <div className="flex justify-end">
        <OtherPurchaseCreateButton
          suppliers={suppliers || []}
          locations={locations || []}
          inventoryItems={inventoryItems || []}
          units={units || []}
        />
      </div>

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>No. Faktur</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Jumlah</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {normalizedPurchases.length > 0 ? (
              normalizedPurchases.map((p: any) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-sm">{p.invoice_number}</TableCell>
                  <TableCell>{formatDate(p.purchase_date)}</TableCell>
                  <TableCell>{p.supplier?.name}</TableCell>
                  <TableCell>
                    <div className="text-sm space-y-1">
                      {p.purchase_items.map((item: any) => (
                        <div key={item.id}>
                          {item.inventory_item?.name}
                        </div>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="text-sm space-y-1">
                      {p.purchase_items.map((item: any) => (
                        <div key={item.id}>
                          {item.quantity}
                        </div>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-medium">{formatCurrency(p.total_cost)}</TableCell>
                  <TableCell>
                    <Badge variant={PAYMENT_STATUS_LABELS[p.payment_status]?.variant}>
                      {PAYMENT_STATUS_LABELS[p.payment_status]?.label}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  Belum ada pembelian lainnya
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
