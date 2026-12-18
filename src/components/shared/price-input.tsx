"use client"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/**
 * Rupiah price input. Displays formatted Indonesian rupiah (1.234.567)
 * while accepting numeric input, and returns the numeric value.
 */
export function PriceInput({
  value,
  onChange,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type" | "inputMode"> & {
  value: number | null
  onChange: (value: number) => void
}) {
  const displayValue = value === null || Number.isNaN(value) ? "" : new Intl.NumberFormat("id-ID").format(Math.floor(value))

  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
      <Input
        {...props}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className={cn("pl-9 tabular-nums", className)}
        value={displayValue}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "")
          const num = digits === "" ? 0 : Number(digits)
          onChange(num)
        }}
      />
    </div>
  )
}
