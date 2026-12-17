"use client"

import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, CheckCircle2, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { formatCurrency } from "@/lib/utils/format"
import { cn } from "@/lib/utils"

import { getNotifications } from "./actions"
import type { NotificationTone } from "./parse"

const POLL_MS = 60_000

const DOT: Record<NotificationTone, string> = {
  danger: "bg-destructive",
  warning: "bg-amber-500",
  info: "bg-sky-500",
  success: "bg-green-600",
  neutral: "bg-muted-foreground",
}

export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const query = useQuery({
    // Keyed by path: counts change after acting on a page (approving, receiving...).
    queryKey: ["notifications", pathname],
    queryFn: async () => {
      const result = await getNotifications()
      if (!result.ok) throw new Error(result.error)
      return result.data
    },
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const items = query.data ?? null
  const error = query.isError
  const load = () => void query.refetch()

  const count = items?.length ?? 0

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) load()
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={count > 0 ? `Notifikasi, ${count} perlu perhatian` : "Notifikasi"}
        >
          <Bell className="size-4" />
          {count > 0 && (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">Notifikasi</p>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Muat ulang notifikasi" onClick={load}>
            <RefreshCw className={cn("size-3.5", query.isFetching && "animate-spin")} />
          </Button>
        </div>
        {items === null && !error ? (
          <div className="space-y-2 p-3">
            <div className="h-10 animate-pulse rounded-md bg-muted" />
            <div className="h-10 animate-pulse rounded-md bg-muted" />
          </div>
        ) : error && items === null ? (
          <p className="p-4 text-center text-sm text-muted-foreground">Notifikasi gagal dimuat. Coba muat ulang.</p>
        ) : count === 0 ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="size-6 text-green-600" />
            Tidak ada yang perlu ditindaklanjuti.
          </div>
        ) : (
          <ul className="max-h-96 overflow-y-auto py-1">
            {items!.map((item) => (
              <li key={item.kind}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="flex gap-3 px-3 py-2 outline-none hover:bg-muted focus-visible:bg-muted"
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[item.tone])} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{item.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {item.detail}
                      {item.amount != null && ` · sisa ${formatCurrency(item.amount)}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
