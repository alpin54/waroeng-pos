"use client"

import { Plus, Trash2 } from "lucide-react"
import { usePathname, useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { SearchableSelect } from "@/components/shared/searchable-select"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/utils/format"
import { ORDER_TYPE_VALUES, recipeSchema } from "@/lib/validations/product"
import { saveRecipe } from "./actions"

type OrderType = (typeof ORDER_TYPE_VALUES)[number]

const ORDER_LABELS: Record<OrderType, string> = { dine_in: "Makan di tempat", takeaway: "Bungkus", delivery: "Delivery" }

export type RecipeLine = {
  key: string
  inventory_item_id: string
  quantity: number
  unit_id: string
  applies_to_order_types: OrderType[]
}

export type RecipeEditorData = {
  products: { id: string; name: string; sku: string; variants: { id: string; name: string }[] }[]
  /** keyed by `${productId}:${variantId ?? ""}` */
  recipes: Record<string, RecipeLine[]>
  items: { id: string; name: string; sku: string; base_unit_id: string; unit_cost: number }[]
  units: { id: string; code: string }[]
  conversions: { from_unit_id: string; to_unit_id: string; factor: number }[]
}

export function RecipeEditor({ data, productId }: { data: RecipeEditorData; productId: string | null }) {
  const router = useRouter()
  const pathname = usePathname()
  const product = data.products.find((p) => p.id === productId) ?? null
  const [variantId, setVariantId] = useState<string | null>(product?.variants[0]?.id ?? null)

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center">
          <span className="text-sm font-medium">Produk</span>
          <div className="sm:w-96">
            <SearchableSelect
              value={productId ?? ""}
              onChange={(id) => router.push(`${pathname}?product=${id}`)}
              options={data.products.map((p) => ({
                value: p.id,
                label: p.name,
                description: `${p.sku}${p.variants.length ? ` · ${p.variants.length} varian` : ""}`,
              }))}
              placeholder="Pilih produk"
              searchPlaceholder="Cari produk..."
            />
          </div>
        </CardContent>
      </Card>

      {!product ? (
        <p className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          Pilih produk untuk mengatur resepnya.
        </p>
      ) : (
        <>
          {product.variants.length > 0 ? (
            <Tabs value={variantId ?? ""} onValueChange={setVariantId}>
              <TabsList className="flex-wrap">
                {product.variants.map((v) => (
                  <TabsTrigger key={v.id} value={v.id}>
                    {v.name}
                    {!data.recipes[`${product.id}:${v.id}`]?.length ? (
                      <span className="ml-1 size-1.5 rounded-full bg-amber-500" aria-label="belum ada resep" />
                    ) : null}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
          <RecipeForm
            key={`${product.id}:${variantId ?? ""}`}
            data={data}
            productId={product.id}
            variantId={product.variants.length ? variantId : null}
            title={`${product.name}${product.variants.length ? ` – ${product.variants.find((v) => v.id === variantId)?.name}` : ""}`}
            initial={data.recipes[`${product.id}:${product.variants.length ? (variantId ?? "") : ""}`] ?? []}
          />
        </>
      )}
    </div>
  )
}

function RecipeForm({
  data,
  productId,
  variantId,
  title,
  initial,
}: {
  data: RecipeEditorData
  productId: string
  variantId: string | null
  title: string
  initial: RecipeLine[]
}) {
  const [lines, setLines] = useState<RecipeLine[]>(initial)
  const [errors, setErrors] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const itemById = new Map(data.items.map((i) => [i.id, i]))
  const unitById = new Map(data.units.map((u) => [u.id, u]))

  // factor to convert 1 `unit` into the item's base unit (null = no conversion)
  const factorToBase = (itemId: string, unitId: string) => {
    const base = itemById.get(itemId)?.base_unit_id
    if (!base || !unitId) return null
    if (unitId === base) return 1
    const direct = data.conversions.find((c) => c.from_unit_id === unitId && c.to_unit_id === base)
    if (direct) return direct.factor
    const reverse = data.conversions.find((c) => c.from_unit_id === base && c.to_unit_id === unitId)
    return reverse ? 1 / reverse.factor : null
  }

  const unitsFor = (itemId: string) => {
    const base = itemById.get(itemId)?.base_unit_id
    if (!base) return []
    return data.units.filter((u) => factorToBase(itemId, u.id) !== null)
  }

  const lineCost = (line: RecipeLine) => {
    const factor = factorToBase(line.inventory_item_id, line.unit_id)
    const item = itemById.get(line.inventory_item_id)
    if (factor === null || !item || !Number.isFinite(line.quantity)) return 0
    return line.quantity * factor * item.unit_cost
  }

  const costFor = (type: OrderType) =>
    lines.filter((l) => l.applies_to_order_types.includes(type)).reduce((sum, l) => sum + lineCost(l), 0)

  const update = (key: string, patch: Partial<RecipeLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  function save() {
    const payload = {
      product_id: productId,
      variant_id: variantId,
      items: lines.map(({ inventory_item_id, quantity, unit_id, applies_to_order_types }) => ({
        inventory_item_id,
        quantity,
        unit_id,
        applies_to_order_types,
      })),
    }
    const parsed = recipeSchema.safeParse(payload)
    if (!parsed.success) {
      setErrors(parsed.error.issues[0]?.message ?? "Resep tidak valid")
      return
    }
    setErrors(null)
    startTransition(async () => {
      const result = await saveRecipe(parsed.data)
      if (!result.ok) {
        toast.error("Resep gagal disimpan", { description: result.error })
        return
      }
      toast.success("Resep disimpan", {
        description:
          result.data.items === 0
            ? "Resep dikosongkan: penjualan produk ini tidak memotong stok."
            : "Penjualan berikutnya memotong stok sesuai resep ini.",
      })
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Resep: {title}</CardTitle>
          <CardDescription>Takaran untuk 1 porsi. Stok dipotong dalam satuan dasar bahan.</CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            setLines((prev) => [
              ...prev,
              {
                key: crypto.randomUUID(),
                inventory_item_id: "",
                quantity: 0,
                unit_id: "",
                applies_to_order_types: [...ORDER_TYPE_VALUES],
              },
            ])
          }
        >
          <Plus className="size-4" />
          Tambah Bahan
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {lines.length === 0 ? (
          <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            Belum ada bahan. Tanpa resep, penjualan produk ini tidak memotong stok dan HPP-nya 0.
          </p>
        ) : (
          <div className="divide-y rounded-lg border">
            {lines.map((line) => {
              const units = unitsFor(line.inventory_item_id)
              const base = unitById.get(itemById.get(line.inventory_item_id)?.base_unit_id ?? "")
              return (
                <div
                  key={line.key}
                  className="grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_7rem_6rem_auto_6rem_2.5rem] md:items-center"
                >
                  <SearchableSelect
                    value={line.inventory_item_id}
                    onChange={(id) => update(line.key, { inventory_item_id: id, unit_id: itemById.get(id)?.base_unit_id ?? "" })}
                    options={data.items.map((i) => ({
                      value: i.id,
                      label: i.name,
                      description: i.sku,
                      disabled: i.id !== line.inventory_item_id && lines.some((l) => l.inventory_item_id === i.id),
                    }))}
                    placeholder="Pilih bahan"
                    searchPlaceholder="Cari bahan..."
                  />
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    className="text-right"
                    aria-label="Takaran"
                    value={line.quantity || ""}
                    onChange={(e) => update(line.key, { quantity: e.target.value === "" ? 0 : e.target.valueAsNumber })}
                  />
                  <Select value={line.unit_id} onValueChange={(v) => update(line.key, { unit_id: v })}>
                    <SelectTrigger className="w-full" aria-label="Satuan">
                      <SelectValue placeholder={base?.code ?? "Satuan"} />
                    </SelectTrigger>
                    <SelectContent>
                      {units.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {ORDER_TYPE_VALUES.map((type) => (
                      <label key={type} className="flex items-center gap-1.5 text-xs">
                        <Checkbox
                          checked={line.applies_to_order_types.includes(type)}
                          onCheckedChange={(checked) =>
                            update(line.key, {
                              applies_to_order_types: checked
                                ? [...line.applies_to_order_types, type]
                                : line.applies_to_order_types.filter((t) => t !== type),
                            })
                          }
                        />
                        {ORDER_LABELS[type]}
                      </label>
                    ))}
                  </div>
                  <span className="text-right text-sm text-muted-foreground">{formatCurrency(lineCost(line))}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Hapus bahan"
                    onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <dl className="grid grid-cols-3 gap-4 text-sm">
            {ORDER_TYPE_VALUES.map((type) => (
              <div key={type}>
                <dt className="text-muted-foreground">Est. HPP {ORDER_LABELS[type].toLowerCase()}</dt>
                <dd className="font-semibold">{formatCurrency(costFor(type))}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col items-end gap-2">
            {errors ? <p className={cn("text-sm text-destructive")}>{errors}</p> : null}
            <Button onClick={save} disabled={isPending}>
              {isPending ? "Menyimpan..." : "Simpan Resep"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
