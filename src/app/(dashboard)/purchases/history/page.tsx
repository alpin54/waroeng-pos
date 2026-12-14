import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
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

const PURCHASE_TYPE_LABELS: Record<string, string> = {
  chicken: "Pembelian Ayam",
  other: "Pembelian Lainnya",
}

export default async function PurchaseHistoryPage() {
  await getSessionUser()
  const supabase = await createClient()

  const { data: purchases } = await supabase
    .from("purchases")
    .select(
      `
      id,
      invoice_number,
      purchase_date,
      purchase_type,
      total_cost,
      payment_status,
      supplier:suppliers(name),
      purchase_items (
        id,
        quantity,
        inventory_item:inventory_items(name)
      ),
      chicken_purchase_details (
        total_chickens,
        status
      )
    `
    )
    .order("purchase_date", { ascending: false })
    .limit(100)

  const normalizedPurchases = (purchases ?? []).map((p: any) => {
    const supplier = Array.isArray(p.supplier) ? p.supplier[0] : p.supplier
    const purchaseItems = Array.isArray(p.purchase_items) ? p.purchase_items : [p.purchase_items]
    const chickenDetails = Array.isArray(p.chicken_purchase_details)
      ? p.chicken_purchase_details[0]
      : p.chicken_purchase_details
    return { ...p, supplier, purchase_items: purchaseItems, chicken_detail: chickenDetails }
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Riwayat Pembelian"
        description="Lihat semua pembelian ayam dan bahan baku"
        breadcrumbs={[
          { label: "Pembelian", href: "/purchases" },
          { label: "Riwayat Pembelian" },
        ]}
      />

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>No. Faktur</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Tipe</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Detail</TableHead>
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
                  <TableCell>
                    <Badge variant="outline" className="text-xs">
                      {PURCHASE_TYPE_LABELS[p.purchase_type] || p.purchase_type}
                    </Badge>
                  </TableCell>
                  <TableCell>{p.supplier?.name}</TableCell>
                  <TableCell className="text-sm">
                    {p.purchase_type === "chicken" ? (
                      <div>
                        {p.chicken_detail?.total_chickens} ekor ayam
                        <br />
                        <span className="text-xs text-muted-foreground">
                          Status: {p.chicken_detail?.status === "not_processed" && "Belum Diproses"}
                          {p.chicken_detail?.status === "partially_processed" && "Sebagian Diproses"}
                          {p.chicken_detail?.status === "processed" && "Selesai Diproses"}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs space-y-1">
                        {p.purchase_items.slice(0, 2).map((item: any) => (
                          <div key={item.id}>{item.inventory_item?.name} ({item.quantity})</div>
                        ))}
                        {p.purchase_items.length > 2 && (
                          <div className="text-muted-foreground">+{p.purchase_items.length - 2} item lainnya</div>
                        )}
                      </div>
                    )}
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
                  Belum ada riwayat pembelian
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
