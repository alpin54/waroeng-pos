import Link from "next/link"
import { Scissors } from "lucide-react"

import { Button } from "@/components/ui/button"
import { StockView } from "@/features/inventory/stock-view"
import { assertRole, getSessionUser } from "@/lib/auth/session"

export default async function ChickenStockPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return (
    <StockView
      session={session}
      types={["whole_chicken", "chicken_part"]}
      title="Stok Ayam"
      description="Ayam utuh yang belum dipotong dan stok potongan ayam per lokasi."
      pivot
      extraActions={
        <Button variant="outline" asChild>
          <Link href="/purchases/chicken">
            <Scissors className="size-4" aria-hidden />
            Potong Ayam
          </Link>
        </Button>
      }
    />
  )
}
