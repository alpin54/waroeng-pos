"use client"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/**
 * Rupiah amount input. Holds digits only (whole rupiah) as a string, so ""
 * means "not filled in yet", and displays them with id-ID grouping.
 */
export function CurrencyInput({
  value,
  onValueChange,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type" | "inputMode"> & {
  value: string
  onValueChange: (digits: string) => void
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
      <Input
        {...props}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className={cn("pl-9 tabular-nums", className)}
        value={value === "" ? "" : new Intl.NumberFormat("id-ID").format(Number(value))}
        onChange={(e) => onValueChange(e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 12))}
      />
    </div>
  )
}
