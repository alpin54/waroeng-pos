"use client"

import { Search } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState, useTransition } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { rangePresets, type DayRange } from "@/lib/utils/date-range"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { SALE_STATUS, SALE_STATUS_VALUES } from "./constants"

const ALL = "all"

export function SalesHistoryFilters({
  range,
  outlets,
  outlet,
  status,
  method,
  query,
}: {
  range: DayRange
  outlets: { id: string; name: string }[]
  outlet: string | null
  status: string | null
  method: string | null
  query: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [search, setSearch] = useState(query)
  const [isPending, startTransition] = useTransition()

  function apply(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString())
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "" || value === ALL) next.delete(key)
      else next.set(key, value)
    }
    next.delete("page") // any filter change restarts pagination
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  const presets = rangePresets()

  return (
    <div className={cn("space-y-3 transition-opacity", isPending && "opacity-60")} aria-busy={isPending}>
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((p) => {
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
      </div>

      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <form
          className="relative md:w-72"
          onSubmit={(e) => {
            e.preventDefault()
            apply({ q: search.trim() })
          }}
        >
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            placeholder="Cari no. invoice, tekan Enter"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              if (e.target.value === "" && query) apply({ q: null })
            }}
            aria-label="Cari nomor invoice"
          />
        </form>
        {outlets.length > 1 ? (
          <Select value={outlet ?? ALL} onValueChange={(v) => apply({ outlet: v })}>
            <SelectTrigger className="md:w-48" aria-label="Outlet">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua outlet</SelectItem>
              {outlets.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Select value={status ?? ALL} onValueChange={(v) => apply({ status: v })}>
          <SelectTrigger className="md:w-44" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua status</SelectItem>
            {SALE_STATUS_VALUES.map((s) => (
              <SelectItem key={s} value={s}>
                {SALE_STATUS[s].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={method ?? ALL} onValueChange={(v) => apply({ method: v })}>
          <SelectTrigger className="md:w-44" aria-label="Metode pembayaran">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua pembayaran</SelectItem>
            {Object.entries(PAYMENT_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
