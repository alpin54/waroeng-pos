"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"

import { SearchableSelect } from "@/components/shared/searchable-select"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const ALL = "all"

/** A select bound to one URL search param (resets pagination). */
export function ParamSelect({
  param,
  value,
  allLabel,
  options,
  label,
  searchable,
  className = "w-48",
}: {
  param: string
  value: string | null
  allLabel: string
  options: { value: string; label: string }[]
  label: string
  searchable?: boolean
  className?: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [, startTransition] = useTransition()

  function apply(v: string) {
    const next = new URLSearchParams(params.toString())
    if (!v || v === ALL) next.delete(param)
    else next.set(param, v)
    next.delete("page")
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  if (searchable) {
    return (
      <SearchableSelect
        className={className}
        value={value ?? ALL}
        onChange={apply}
        placeholder={allLabel}
        searchPlaceholder={`Cari ${label.toLowerCase()}...`}
        options={[{ value: ALL, label: allLabel }, ...options]}
      />
    )
  }
  return (
    <Select value={value ?? ALL} onValueChange={apply}>
      <SelectTrigger size="sm" className={className} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
