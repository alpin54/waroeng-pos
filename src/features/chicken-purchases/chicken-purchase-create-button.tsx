"use client"

import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  ChickenPurchaseFormDialog,
  type LocationOption,
  type SupplierOption,
} from "./chicken-purchase-form-dialog"

export function ChickenPurchaseCreateButton({
  suppliers,
  locations,
  wholeChickenItemId,
  userId,
}: {
  suppliers: SupplierOption[]
  locations: LocationOption[]
  wholeChickenItemId: string
  userId: string
}) {
  const router = useRouter()

  return (
    <ChickenPurchaseFormDialog
      suppliers={suppliers}
      locations={locations}
      wholeChickenItemId={wholeChickenItemId}
      userId={userId}
      onCreated={() => router.refresh()}
      trigger={
        <Button disabled={!wholeChickenItemId}>
          <Plus className="size-4" />
          Catat Pembelian
        </Button>
      }
    />
  )
}
