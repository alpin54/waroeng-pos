"use client"

import { useRouter } from "next/navigation"
import { StockTransferFormDialog } from "./stock-transfer-form-dialog"

interface StockTransferCreateButtonProps {
  locations: Array<{ id: string; name: string }>
  inventoryItems: Array<{ id: string; name: string }>
}

export function StockTransferCreateButton({
  locations,
  inventoryItems,
}: StockTransferCreateButtonProps) {
  const router = useRouter()

  return (
    <StockTransferFormDialog
      locations={locations}
      inventoryItems={inventoryItems}
      onSuccess={() => router.refresh()}
    />
  )
}
