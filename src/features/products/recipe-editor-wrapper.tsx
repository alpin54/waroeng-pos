"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { RecipeEditor } from "./recipe-editor"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

interface RecipeEditorWrapperProps {
  products: Array<{ id: string; name: string }>
  recipesByProduct: Record<string, any[]>
  inventoryItems: Array<{ id: string; name: string }>
  units: Array<{ id: string; code: string }>
}

export function RecipeEditorWrapper({
  products,
  recipesByProduct,
  inventoryItems,
  units,
}: RecipeEditorWrapperProps) {
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || "")
  const router = useRouter()

  const selectedProduct = products.find(p => p.id === selectedProductId)
  const selectedRecipe = recipesByProduct[selectedProductId] || []

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Pilih Produk</CardTitle>
          <CardDescription>Pilih produk untuk mengedit resepnya</CardDescription>
        </CardHeader>
        <CardContent>
          <Select value={selectedProductId} onValueChange={setSelectedProductId}>
            <SelectTrigger>
              <SelectValue placeholder="Pilih produk" />
            </SelectTrigger>
            <SelectContent>
              {products.map(p => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {selectedProduct && (
        <Card>
          <CardHeader>
            <CardTitle>Resep: {selectedProduct.name}</CardTitle>
            <CardDescription>Kelola bahan yang digunakan dalam produk ini</CardDescription>
          </CardHeader>
          <CardContent>
            <RecipeEditor
              productId={selectedProduct.id}
              productName={selectedProduct.name}
              recipeItems={selectedRecipe}
              inventoryItems={inventoryItems}
              units={units}
              onRefresh={() => router.refresh()}
            />
          </CardContent>
        </Card>
      )}
    </div>
  )
}
