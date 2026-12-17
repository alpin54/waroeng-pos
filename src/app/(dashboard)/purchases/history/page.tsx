import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { formatCurrency, formatDate, formatNumber, formatQuantity } from "@/lib/utils/format"
import { PAYMENT_STATUS, type PaymentStatus } from "@/features/purchases/constants"
import { AttachmentButton } from "@/features/attachments/attachment-button"
import { PayPurchaseButton } from "@/features/purchases/pay-purchase-dialog"

type Ref<T> = T | T[] | null

type RawPurchase = {
  id: string
  invoice_number: string
  purchase_date: string
  is_chicken_purchase: boolean
  total_cost: number | string
  payment_status: PaymentStatus
  attachment_url: string | null
  purchase_payments: { amount: number | string }[]
  suppliers: Ref<{ name: string }>
  inventory_locations: Ref<{ name: string }>
  purchase_items: {
    id: string
    purchase_quantity: number | string
    inventory_items: Ref<{ name: string }>
    units: Ref<{ code: string }>
  }[]
  chicken_purchase_details: Ref<{
    total_chickens: number
    total_weight_kg: number | string
    remaining_chickens: number
    status: "pending" | "partially_processed" | "processed" | "closed"
  }>
}

const BATCH_STATUS = {
  pending: "Belum diproses",
  partially_processed: "Sebagian diproses",
  processed: "Selesai diproses",
  closed: "Ditutup",
} as const

export default async function PurchaseHistoryPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("purchases")
    .select(
      `id, invoice_number, purchase_date, is_chicken_purchase, total_cost, payment_status, attachment_url,
       purchase_payments(amount), suppliers(name), inventory_locations(name),
       purchase_items(id, purchase_quantity, inventory_items(name), units(code)),
       chicken_purchase_details(total_chickens, total_weight_kg, remaining_chickens, status)`
    )
    .order("purchase_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200)

  const rows = (data ?? []) as RawPurchase[]

  return (
    <div>
      <PageHeader
        title="Riwayat Pembelian"
        description="Semua pembelian ayam dan bahan baku"
        breadcrumbs={[{ label: "Pembelian", href: "/purchases" }, { label: "Riwayat Pembelian" }]}
      />

      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Gagal memuat riwayat pembelian. Muat ulang halaman atau hubungi admin.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>No. Faktur</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Jenis</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Lokasi</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Pembayaran</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Lampiran</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                    Belum ada riwayat pembelian.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((p) => {
                  const chicken = one(p.chicken_purchase_details)
                  const status = PAYMENT_STATUS[p.payment_status]
                  const paid = p.purchase_payments.reduce((sum, x) => sum + Number(x.amount), 0)
                  const outstanding = Math.max(0, Math.round((Number(p.total_cost) - paid) * 100) / 100)
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.invoice_number}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(p.purchase_date)}</TableCell>
                      <TableCell>
                        <StatusBadge tone={p.is_chicken_purchase ? "warning" : "neutral"}>
                          {p.is_chicken_purchase ? "Ayam" : "Lainnya"}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>{one(p.suppliers)?.name ?? "-"}</TableCell>
                      <TableCell>{one(p.inventory_locations)?.name ?? "-"}</TableCell>
                      <TableCell className="min-w-48 text-sm">
                        {chicken ? (
                          <>
                            {formatNumber(chicken.total_chickens)} ekor · {formatQuantity(chicken.total_weight_kg, "kg")}
                            <p className="text-xs text-muted-foreground">
                              {BATCH_STATUS[chicken.status]}
                              {chicken.remaining_chickens > 0 ? ` · sisa ${chicken.remaining_chickens} ekor` : ""}
                            </p>
                          </>
                        ) : (
                          <>
                            {p.purchase_items.slice(0, 2).map((item) => (
                              <div key={item.id}>
                                {one(item.inventory_items)?.name}{" "}
                                <span className="text-muted-foreground">
                                  {formatQuantity(item.purchase_quantity, one(item.units)?.code)}
                                </span>
                              </div>
                            ))}
                            {p.purchase_items.length > 2 ? (
                              <p className="text-xs text-muted-foreground">+{p.purchase_items.length - 2} item lainnya</p>
                            ) : null}
                          </>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium whitespace-nowrap">
                        {formatCurrency(p.total_cost)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div>
                            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                            {outstanding > 0 && paid > 0 ? (
                              <p className="mt-1 text-xs whitespace-nowrap text-muted-foreground">
                                sisa {formatCurrency(outstanding)}
                              </p>
                            ) : null}
                          </div>
                          {outstanding > 0 ? (
                            <PayPurchaseButton
                              purchaseId={p.id}
                              invoiceNumber={p.invoice_number}
                              purchaseDate={p.purchase_date}
                              outstanding={outstanding}
                            />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <AttachmentButton
                          entity="purchase"
                          id={p.id}
                          hasAttachment={Boolean(p.attachment_url)}
                          label={p.invoice_number}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
