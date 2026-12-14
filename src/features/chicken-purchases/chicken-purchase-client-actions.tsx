"use client"

import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import { ProcessBatchDialog, type TemplatePart } from "./process-batch-dialog"

export function ChickenPurchaseClientActions({
  purchaseId,
  templateId,
  templateParts,
  wholeChickenItemId,
  processingLocationId,
  remainingChickens,
  userId,
}: {
  purchaseId: string
  templateId: string
  templateParts: TemplatePart[]
  wholeChickenItemId: string
  processingLocationId: string
  remainingChickens: number
  userId: string
}) {
  const router = useRouter()

  return (
    <ProcessBatchDialog
      purchaseId={purchaseId}
      templateId={templateId}
      templateParts={templateParts}
      wholeChickenItemId={wholeChickenItemId}
      processingLocationId={processingLocationId}
      remainingChickens={remainingChickens}
      userId={userId}
      onProcessed={() => router.refresh()}
      trigger={
        <Button size="sm" variant="outline">
          Proses
        </Button>
      }
    />
  )
}
