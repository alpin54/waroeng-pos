"use client"

import { useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import { Checkbox } from "@/components/ui/checkbox"

interface RecipeItem {
  id: string
  inventory_item_id: string
  quantity: number
  unit_id: string
  applies_to_order_types: string[]
  inventory_item?: { name: string }
  unit?: { code: string }
}

interface RecipeEditorProps {
  productId: string
  productName: string
  recipeItems: RecipeItem[]
  inventoryItems: Array<{ id: string; name: string }>
  units: Array<{ id: string; code: string }>
  onRefresh?: () => void
}

const ORDER_TYPES = [
  { value: "dine_in", label: "Makan di Tempat" },
  { value: "takeaway", label: "Bungkus" },
  { value: "delivery", label: "Delivery" },
]

export function RecipeEditor({
  productId,
  productName,
  recipeItems,
  inventoryItems,
  units,
  onRefresh,
}: RecipeEditorProps) {
  const [items, setItems] = useState<RecipeItem[]>(recipeItems)
  const [pending, setPending] = useState(false)
  const supabase = createClient()

  const addItem = () => {
    setItems([
      ...items,
      {
        id: `new-${Date.now()}`,
        inventory_item_id: "",
        quantity: 1,
        unit_id: "",
        applies_to_order_types: ["dine_in", "takeaway", "delivery"],
      },
    ])
  }

  const removeItem = (id: string) => {
    setItems(items.filter(item => item.id !== id))
  }

  const updateItem = (id: string, field: string, value: any) => {
    setItems(
      items.map(item => (item.id === id ? { ...item, [field]: value } : item))
    )
  }

  const toggleOrderType = (id: string, orderType: string) => {
    setItems(
      items.map(item => {
        if (item.id === id) {
          const types = item.applies_to_order_types || []
          const newTypes = types.includes(orderType)
            ? types.filter(t => t !== orderType)
            : [...types, orderType]
          return { ...item, applies_to_order_types: newTypes }
        }
        return item
      })
    )
  }

  async function saveRecipe() {
    try {
      setPending(true)

      // Delete all existing recipe items for this product
      const { error: deleteError } = await supabase
        .from("product_recipes")
        .delete()
        .eq("product_id", productId)

      if (deleteError) {
        toast.error(`Gagal menghapus resep lama: ${deleteError.message}`)
        return
      }

      // Filter out new items without required fields and insert valid ones
      const validItems = items
        .filter(item => item.inventory_item_id && item.unit_id)
        .filter(item => !item.id.startsWith("new-") || item.quantity > 0)

      if (validItems.length > 0) {
        const { error: insertError } = await supabase
          .from("product_recipe_items")
          .insert(
            validItems.map(item => ({
              product_id: productId,
              inventory_item_id: item.inventory_item_id,
              quantity: item.quantity,
              unit_id: item.unit_id,
              applies_to_order_types: item.applies_to_order_types || [
                "dine_in",
                "takeaway",
                "delivery",
              ],
            }))
          )

        if (insertError) {
          toast.error(`Gagal menyimpan resep: ${insertError.message}`)
          return
        }
      }

      toast.success(`Resep untuk "${productName}" berhasil disimpan`)
      onRefresh?.()
    } catch (err) {
      console.error("Error:", err)
      toast.error("Terjadi kesalahan saat menyimpan resep")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted border-b">
            <tr>
              <th className="text-left p-2 font-medium">Bahan</th>
              <th className="text-right p-2 font-medium w-24">Qty</th>
              <th className="text-left p-2 font-medium w-20">Satuan</th>
              <th className="text-left p-2 font-medium">Tipe Pesanan</th>
              <th className="text-center p-2 w-10"></th>
            </tr>
          </thead>
          <tbody>
            {items.length > 0 ? (
              items.map(item => (
                <tr key={item.id} className="border-b hover:bg-muted/50">
                  <td className="p-2">
                    <Select
                      value={item.inventory_item_id}
                      onValueChange={value =>
                        updateItem(item.id, "inventory_item_id", value)
                      }
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="Pilih bahan" />
                      </SelectTrigger>
                      <SelectContent>
                        {inventoryItems.map(i => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="p-2">
                    <Input
                      type="number"
                      step="0.01"
                      className="h-8 text-right"
                      value={item.quantity}
                      onChange={e =>
                        updateItem(item.id, "quantity", Number(e.target.value))
                      }
                    />
                  </td>
                  <td className="p-2">
                    <Select
                      value={item.unit_id}
                      onValueChange={value =>
                        updateItem(item.id, "unit_id", value)
                      }
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="Unit" />
                      </SelectTrigger>
                      <SelectContent>
                        {units.map(u => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.code}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="p-2">
                    <div className="flex gap-2">
                      {ORDER_TYPES.map(ot => (
                        <label
                          key={ot.value}
                          className="flex items-center gap-1 text-xs cursor-pointer"
                        >
                          <Checkbox
                            checked={(item.applies_to_order_types || []).includes(
                              ot.value
                            )}
                            onCheckedChange={() =>
                              toggleOrderType(item.id, ot.value)
                            }
                          />
                          {ot.label}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td className="p-2 text-center">
                    {items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="text-destructive hover:bg-destructive/10 rounded p-1"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="text-center text-muted-foreground py-4 text-xs">
                  Belum ada bahan. Tambahkan bahan untuk resep ini.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addItem}
        >
          <Plus className="h-4 w-4 mr-2" />
          Tambah Bahan
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={saveRecipe}
          disabled={pending}
        >
          {pending ? "Menyimpan..." : "Simpan Resep"}
        </Button>
      </div>
    </div>
  )
}
