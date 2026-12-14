"use client"

import { useRouter } from "next/navigation"
import { OtherPurchaseFormDialog } from "./other-purchase-form-dialog"

interface OtherPurchaseCreateButtonProps {
  suppliers: Array<{ id: string; name: string }>
  locations: Array<{ id: string; name: string }>
  inventoryItems: Array<{
    id: string
    name: string
    base_unit_id: string
  }>
  units: Array<{ id: string; code: string }>
}

export function OtherPurchaseCreateButton({
  suppliers,
  locations,
  inventoryItems,
  units,
}: OtherPurchaseCreateButtonProps) {
  const router = useRouter()

  return (
    <OtherPurchaseFormDialog
      suppliers={suppliers}
      locations={locations}
      inventoryItems={inventoryItems}
      units={units}
      onSuccess={() => router.refresh()}
    />
  )
}
