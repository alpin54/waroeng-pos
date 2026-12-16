"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { rangePresets, type DayRange } from "@/lib/utils/date-range"

const ALL = "all"

export function ExpenseFilters({
  range,
  locations,
  location,
  categories,
  category,
  status,
}: {
  range: DayRange
  locations: { value: string; label: string }[]
  location: string | null
  categories: { id: string; name: string }[]
  category: string | null
  status: string | null
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function apply(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString())
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "" || value === ALL) next.delete(key)
      else next.set(key, value)
    }
    next.delete("page")
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-2 transition-opacity", isPending && "opacity-60")} aria-busy={isPending}>
      {rangePresets().map((p) => {
        const active = p.range.from === range.from && p.range.to === range.to
        return (
          <Button
            key={p.label}
            size="sm"
            variant={active ? "default" : "outline"}
            onClick={() => apply({ from: p.range.from, to: p.range.to })}
          >
            {p.label}
          </Button>
        )
      })}
      <div className="flex items-center gap-1">
        <Input
          type="date"
          aria-label="Dari tanggal"
          className="h-8 w-38"
          value={range.from}
          max={range.to}
          onChange={(e) => e.target.value && apply({ from: e.target.value })}
        />
        <span className="text-sm text-muted-foreground">–</span>
        <Input
          type="date"
          aria-label="Sampai tanggal"
          className="h-8 w-38"
          value={range.to}
          min={range.from}
          onChange={(e) => e.target.value && apply({ to: e.target.value })}
        />
      </div>
      <Select value={location ?? ALL} onValueChange={(v) => apply({ location: v })}>
        <SelectTrigger size="sm" className="w-44" aria-label="Lokasi">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Semua lokasi</SelectItem>
          {locations.map((l) => (
            <SelectItem key={l.value} value={l.value}>
              {l.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={category ?? ALL} onValueChange={(v) => apply({ category: v })}>
        <SelectTrigger size="sm" className="w-48" aria-label="Kategori">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Semua kategori</SelectItem>
          {categories.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={status ?? ALL} onValueChange={(v) => apply({ status: v })}>
        <SelectTrigger size="sm" className="w-36" aria-label="Status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Semua status</SelectItem>
          <SelectItem value="posted">Tercatat</SelectItem>
          <SelectItem value="void">Dibatalkan</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
