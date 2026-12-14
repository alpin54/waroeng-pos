import { PageHeader } from "@/components/shared/page-header"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getSessionUser } from "@/lib/auth/session"

export default async function PosPage() {
  await getSessionUser()

  return (
    <div>
      <PageHeader title="POS Kasir" breadcrumbs={[{ label: "POS Kasir" }]} />
      <Card>
        <CardHeader>
          <CardTitle>Segera hadir</CardTitle>
          <CardDescription>
            Antarmuka kasir (produk, keranjang, pembayaran) akan dibangun pada Fase 4.
          </CardDescription>
        </CardHeader>
        <CardContent />
      </Card>
    </div>
  )
}
