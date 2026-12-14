"use client"

import { Store } from "lucide-react"
import { useEffect } from "react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useOutletStore } from "@/stores/outlet-store"

export type OutletOption = { id: string; name: string; code: string }

export function OutletSwitcher({
  outlets,
  allowAll,
}: {
  outlets: OutletOption[]
  allowAll: boolean
}) {
  const { selectedOutletId, setSelectedOutletId } = useOutletStore()

  useEffect(() => {
    if (selectedOutletId === null && !allowAll && outlets.length > 0) {
      setSelectedOutletId(outlets[0].id)
    }
  }, [selectedOutletId, allowAll, outlets, setSelectedOutletId])

  if (outlets.length === 0) {
    return null
  }

  return (
    <Select
      value={selectedOutletId ?? "all"}
      onValueChange={(value) => setSelectedOutletId(value === "all" ? null : value)}
    >
      <SelectTrigger className="w-[200px]">
        <Store className="size-4 text-muted-foreground" />
        <SelectValue placeholder="Pilih outlet" />
      </SelectTrigger>
      <SelectContent>
        {allowAll ? <SelectItem value="all">Semua Outlet</SelectItem> : null}
        {outlets.map((outlet) => (
          <SelectItem key={outlet.id} value={outlet.id}>
            {outlet.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
