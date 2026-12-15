"use client"

import { BookOpen, Pencil } from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency } from "@/lib/utils/format"
import type { ProductInput } from "@/lib/validations/product"
import { ProductFormDialog, type ProductFormOptions } from "./product-form-dialog"

export type ProductRow = {
  id: string
  name: string
  sku: string
  categoryId: string | null
  categoryName: string | null
  price: number
  isActive: boolean
  variants: { id: string; name: string; price: number; isActive: boolean; hpp: number | null; hasRecipe: boolean }[]
  hpp: number | null
  hasRecipe: boolean
  outletNote: string | null
  form: ProductInput
}

function Margin({ price, hpp }: { price: number; hpp: number | null }) {
  if (hpp === null) return <span className="text-muted-foreground">-</span>
  const margin = price > 0 ? ((price - hpp) / price) * 100 : 0
  return (
    <span className={margin < 30 ? "text-destructive" : margin < 50 ? "text-amber-600" : "text-green-700 dark:text-green-400"}>
      {margin.toFixed(0)}%
    </span>
  )
}

export function ProductsTable({ products, options }: { products: ProductRow[]; options: ProductFormOptions }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("all")

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter(
      (p) =>
        (category === "all" || p.categoryId === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    )
  }, [products, query, category])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder="Cari nama atau SKU..."
          className="sm:max-w-xs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="sm:w-52" aria-label="Filter kategori">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua kategori</SelectItem>
            {options.categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Produk</TableHead>
              <TableHead>Kategori</TableHead>
              <TableHead className="text-right">Harga Jual</TableHead>
              <TableHead className="text-right">Est. HPP</TableHead>
              <TableHead className="text-right">Margin</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                  {products.length === 0 ? "Belum ada produk." : "Tidak ada produk yang cocok."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="min-w-56">
                    <p className="font-medium">{p.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{p.sku}</p>
                    {p.outletNote ? <p className="text-xs text-muted-foreground">{p.outletNote}</p> : null}
                    {p.variants.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-xs">
                        {p.variants.map((v) => (
                          <li key={v.id} className={v.isActive ? "" : "text-muted-foreground line-through"}>
                            {v.name} · {formatCurrency(v.price)}
                            {v.hpp !== null ? ` · HPP ${formatCurrency(v.hpp)}` : ""}
                            {v.isActive && !v.hasRecipe ? <span className="text-amber-600"> · tanpa resep</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </TableCell>
                  <TableCell>{p.categoryName ?? "-"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{formatCurrency(p.price)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {p.variants.length > 0 ? (
                      <span className="text-muted-foreground">per varian</span>
                    ) : p.hasRecipe ? (
                      formatCurrency(p.hpp)
                    ) : (
                      <span className="text-amber-600">Belum ada resep</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {p.variants.length > 0 ? null : <Margin price={p.price} hpp={p.hasRecipe ? p.hpp : null} />}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={p.isActive ? "success" : "neutral"}>{p.isActive ? "Aktif" : "Nonaktif"}</StatusBadge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <ProductFormDialog
                        product={p.form}
                        options={options}
                        trigger={
                          <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`}>
                            <Pencil className="size-4" />
                          </Button>
                        }
                      />
                      <Button variant="ghost" size="icon" asChild>
                        <Link href={`/products/recipes?product=${p.id}`} aria-label={`Resep ${p.name}`}>
                          <BookOpen className="size-4" />
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Est. HPP dihitung dari resep makan di tempat × harga rata-rata persediaan saat ini. HPP aktual disimpan per
        transaksi saat penjualan.
      </p>
    </div>
  )
}
