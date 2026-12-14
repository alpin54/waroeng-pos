"use client"

import { useRouter } from "next/navigation"
import { ProductFormDialog } from "./product-form-dialog"

interface ProductCreateButtonProps {
  categories: Array<{ id: string; name: string }>
}

export function ProductCreateButton({ categories }: ProductCreateButtonProps) {
  const router = useRouter()

  return (
    <ProductFormDialog
      categories={categories}
      onSuccess={() => router.refresh()}
    />
  )
}
