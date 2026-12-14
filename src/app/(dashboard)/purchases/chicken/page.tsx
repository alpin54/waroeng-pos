import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils/format"
import { ChickenPurchaseCreateButton } from "@/features/chicken-purchases/chicken-purchase-create-button"
import { ChickenPurchaseClientActions } from "@/features/chicken-purchases/chicken-purchase-client-actions"
import { TemplateEditor } from "@/features/cutting-template/template-editor"

export default async function ChickenPurchasePage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()

  const [{ data: suppliers }, { data: locations }, { data: wholeChickenItem }, { data: template }] = await Promise.all([
    supabase.from("suppliers").select("id, name").eq("is_active", true).order("name"),
    supabase.from("inventory_locations").select("id, name").order("name"),
    supabase.from("inventory_items").select("id").eq("type", "whole_chicken").limit(1).maybeSingle(),
    supabase.from("chicken_cutting_templates").select("id, name").eq("is_default", true).maybeSingle(),
  ]);

  const { data: templateItems } = template
    ? await supabase
        .from("chicken_cutting_template_items")
        .select("id, inventory_item_id, default_quantity_per_chicken, cost_allocation_weight, item:inventory_items(name)")
        .eq("template_id", template.id)
        .eq("is_active", true)
    : { data: [] };

  const normalizedTemplateItems = (templateItems ?? []).map((row) => {
    const item = Array.isArray(row.item) ? row.item[0] : row.item
    return {
      id: row.id,
      inventory_item_id: row.inventory_item_id,
      item_name: item?.name ?? "-",
      default_quantity_per_chicken: row.default_quantity_per_chicken,
      cost_allocation_weight: row.cost_allocation_weight,
    }
  });

  const { data: purchases } = await supabase
    .from("purchases")
    .select(
      "id, invoice_number, purchase_date, total_cost, payment_status, receiving_location_id, supplier:suppliers(name), chicken_purchase_details(total_chickens, remaining_chickens, avg_cost_per_chicken, status)"
    )
    .eq("is_chicken_purchase", true)
    .order("purchase_date", { ascending: false })
    .limit(50);

  const normalizedPurchases = (purchases ?? []).map((p) => {
    const supplier = Array.isArray(p.supplier) ? p.supplier[0] : p.supplier
    const detail = Array.isArray(p.chicken_purchase_details) ? p.chicken_purchase_details[0] : p.chicken_purchase_details
    return { ...p, supplier, detail }
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pembelian Ayam"
        description="Catat pembelian ayam utuh dan proses pemotongan menjadi bagian ayam"
        breadcrumbs={[{ label: "Pembelian", href: "/purchases" }, { label: "Pembelian Ayam" }]}
        actions={
          <ChickenPurchaseCreateButton
            suppliers={suppliers ?? []}
            locations={locations ?? []}
            wholeChickenItemId={wholeChickenItem?.id ?? ""}
            userId={session.id}
          />
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Konfigurasi Potongan Default</CardTitle>
          <CardDescription>
            Template: {template?.name ?? "Belum ada template default"}. Perubahan di sini tidak mengubah riwayat transaksi.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {template ? (
            <TemplateEditor templateId={template.id} items={normalizedTemplateItems} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Belum ada template pemotongan default. Tambahkan melalui seed data atau database.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Riwayat Pembelian Ayam</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Jumlah Ayam</TableHead>
                <TableHead>Sisa</TableHead>
                <TableHead>Total Biaya</TableHead>
                <TableHead>Status</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {normalizedPurchases.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                    Belum ada pembelian ayam.
                  </TableCell>
                </TableRow>
              ) : (
                normalizedPurchases.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs">{p.invoice_number}</TableCell>
                    <TableCell>{formatDate(p.purchase_date)}</TableCell>
                    <TableCell>{p.supplier?.name ?? "-"}</TableCell>
                    <TableCell>{formatNumber(p.detail?.total_chickens)} ekor</TableCell>
                    <TableCell>{formatNumber(p.detail?.remaining_chickens)} ekor</TableCell>
                    <TableCell>{formatCurrency(p.total_cost)}</TableCell>
                    <TableCell>
                      <Badge variant={p.detail?.status === "processed" ? "secondary" : "default"}>
                        {p.detail?.status === "pending"
                          ? "Belum Diproses"
                          : p.detail?.status === "partially_processed"
                            ? "Sebagian Diproses"
                            : p.detail?.status === "processed"
                              ? "Selesai Diproses"
                              : "-"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {p.detail && p.detail.remaining_chickens > 0 && template ? (
                        <ChickenPurchaseClientActions
                          purchaseId={p.id}
                          templateId={template.id}
                          templateParts={normalizedTemplateItems.map((t) => ({
                            inventory_item_id: t.inventory_item_id,
                            item_name: t.item_name,
                            default_quantity_per_chicken: t.default_quantity_per_chicken,
                            cost_allocation_weight: t.cost_allocation_weight,
                          }))}
                          wholeChickenItemId={wholeChickenItem?.id ?? ""}
                          processingLocationId={p.receiving_location_id}
                          remainingChickens={p.detail.remaining_chickens}
                          userId={session.id}
                        />
                      ) : null}
                    </TableCell>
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
