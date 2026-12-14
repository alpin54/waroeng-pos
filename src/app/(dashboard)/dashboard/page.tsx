import { redirect } from "next/navigation"

import { getSessionUser, assertRole } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { PageHeader } from "@/components/shared/page-header"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { formatCurrency, formatNumber } from "@/lib/utils/format"

export default async function DashboardPage() {
  const session = await getSessionUser()

  if (session.profile.role === "cashier") {
    redirect("/pos")
  }

  assertRole(session, ["owner", "admin"])

  const supabase = await createClient()
  const today = new Date().toISOString().slice(0, 10)

  const { data, error } = await supabase.rpc("dashboard_summary", {
    p_start: today,
    p_end: today,
    p_outlet_id: session.profile.role === "owner" ? null : session.outletIds[0] ?? null,
  })

  const summary = (data ?? {}) as {
    sales_total?: number
    transaction_count?: number
    average_transaction?: number
    purchases_total?: number
    expenses_total?: number
    gross_profit?: number
    estimated_net_profit?: number
  }

  const cards = [
    { label: "Penjualan Hari Ini", value: formatCurrency(summary.sales_total) },
    { label: "Total Transaksi", value: formatNumber(summary.transaction_count) },
    { label: "Rata-rata Nilai Transaksi", value: formatCurrency(summary.average_transaction) },
    { label: "Total Pembelian", value: formatCurrency(summary.purchases_total) },
    { label: "Total Pengeluaran Operasional", value: formatCurrency(summary.expenses_total) },
    { label: "Laba Kotor", value: formatCurrency(summary.gross_profit) },
    { label: "Estimasi Laba Bersih", value: formatCurrency(summary.estimated_net_profit) },
  ]

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Ringkasan performa bisnis hari ini"
        breadcrumbs={[{ label: "Dashboard" }]}
      />
      {error ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Gagal memuat data</CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => (
            <Card key={card.label}>
              <CardHeader className="pb-2">
                <CardDescription>{card.label}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-semibold tabular-nums">{card.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
