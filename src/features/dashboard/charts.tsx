"use client"

import { BarChart3, Table2 } from "lucide-react"
import { useState } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts"
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { formatCurrency, formatNumber } from "@/lib/utils/format"

// Validated categorical slots (see globals.css). Assigned in fixed order.
const SLOT = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)"] as const

export type ValueFormat = "currency" | "number"

const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 })
const fmt = (v: number, f: ValueFormat) => (f === "currency" ? formatCurrency(v) : formatNumber(v))
const tick = (v: number) => (Math.abs(v) >= 10_000 ? compact.format(v) : new Intl.NumberFormat("id-ID").format(v))

export type Column = { key: string; label: string; format?: ValueFormat }

/** Card with a chart and its table-view twin (every value reachable without hover). */
export function ChartCard({
  title,
  description,
  columns,
  rows,
  empty,
  className,
  children,
}: {
  title: string
  description?: string
  columns: Column[]
  rows: Record<string, string | number | null>[]
  empty?: string
  className?: string
  children: React.ReactNode
}) {
  const [view, setView] = useState<"chart" | "table">("chart")
  const isEmpty = rows.length === 0

  return (
    <Card className={cn("gap-3", className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="space-y-1">
          <CardTitle className="text-base">{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {!isEmpty ? (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={() => setView(view === "chart" ? "table" : "chart")}
            aria-label={view === "chart" ? `Tampilkan tabel ${title}` : `Tampilkan grafik ${title}`}
          >
            {view === "chart" ? <Table2 className="size-4" /> : <BarChart3 className="size-4" />}
            {view === "chart" ? "Tabel" : "Grafik"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {isEmpty ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            {empty ?? "Belum ada data pada periode ini."}
          </div>
        ) : view === "chart" ? (
          children
        ) : (
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 bg-muted">
                <TableRow>
                  {columns.map((c) => (
                    <TableHead key={c.key} className={c.format ? "text-right" : undefined}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, i) => (
                  <TableRow key={i}>
                    {columns.map((c) => {
                      const v = row[c.key]
                      return (
                        <TableCell key={c.key} className={c.format ? "text-right tabular-nums" : undefined}>
                          {v === null || v === undefined ? "-" : c.format ? fmt(Number(v), c.format) : v}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export type Series = { key: string; label: string }

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full" style={{ background: SLOT[i] }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  )
}

function TooltipBox({
  title,
  items,
}: {
  title: string
  items: { label: string; value: string; color?: string }[]
}) {
  return (
    <div className="min-w-40 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      <ul className="space-y-0.5">
        {items.map((it) => (
          <li key={it.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {it.color ? <span className="size-2 rounded-full" style={{ background: it.color }} aria-hidden /> : null}
              {it.label}
            </span>
            <span className="tabular-nums">{it.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const axisProps = {
  stroke: "var(--viz-axis)",
  tick: { fill: "var(--muted-foreground)", fontSize: 12 },
  tickLine: false,
} as const

/** Lines over time (1-3 series, one y-axis). */
export function TrendChart({
  data,
  xKey,
  series,
  format = "currency",
  height = 240,
}: {
  data: Record<string, string | number>[]
  /** Pre-formatted category label for each point (e.g. "16 Des"). */
  xKey: string
  series: Series[]
  format?: ValueFormat
  height?: number
}) {
  const hasNegative = data.some((d) => series.some((s) => Number(d[s.key]) < 0))
  return (
    <div>
      <Legend series={series} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis dataKey={xKey} minTickGap={24} {...axisProps} />
            <YAxis tickFormatter={tick} width={56} axisLine={false} {...axisProps} />
            {hasNegative ? <ReferenceLine y={0} stroke="var(--viz-axis)" /> : null}
            <Tooltip
              cursor={{ stroke: "var(--viz-axis)", strokeWidth: 1 }}
              content={(props: TooltipContentProps<ValueType, NameType>) =>
                props.active && props.payload?.length ? (
                  <TooltipBox
                    title={String(props.label)}
                    items={series.map((s, i) => ({
                      label: s.label,
                      value: fmt(Number(props.payload?.find((p) => p.dataKey === s.key)?.value ?? 0), format),
                      color: SLOT[i],
                    }))}
                  />
                ) : null
              }
            />
            {series.map((s, i) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={SLOT[i]}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={data.length === 1 ? { r: 4, fill: SLOT[i], strokeWidth: 0 } : false}
                activeDot={{ r: 5, fill: SLOT[i], stroke: "var(--card)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Ranked horizontal bars, one series, value at the bar tip. */
export function RankedBars({
  data,
  labelKey,
  valueKey,
  valueLabel,
  format = "currency",
  extra,
}: {
  data: Record<string, string | number | null>[]
  labelKey: string
  valueKey: string
  valueLabel: string
  format?: ValueFormat
  extra?: { key: string; label: string; format: ValueFormat }[]
}) {
  const height = Math.max(120, data.length * 36 + 16)
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 96, bottom: 0, left: 0 }} barCategoryGap={8}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis
            type="category"
            dataKey={labelKey}
            width={132}
            axisLine={false}
            {...axisProps}
            tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={(props: TooltipContentProps<ValueType, NameType>) => {
              const row = props.payload?.[0]?.payload as Record<string, number | string> | undefined
              if (!props.active || !row) return null
              return (
                <TooltipBox
                  title={String(row[labelKey])}
                  items={[
                    { label: valueLabel, value: fmt(Number(row[valueKey]), format), color: SLOT[0] },
                    ...(extra ?? []).map((e) => ({ label: e.label, value: fmt(Number(row[e.key] ?? 0), e.format) })),
                  ]}
                />
              )
            }}
          />
          <Bar dataKey={valueKey} fill={SLOT[0]} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false}>
            <LabelList
              dataKey={valueKey}
              position="right"
              className="fill-foreground text-xs"
              formatter={(v) => (format === "currency" ? tick(Number(v)) : formatNumber(Number(v)))}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Two series per category as paired horizontal bars (e.g. sold vs wasted). */
export function PairedBars({
  data,
  labelKey,
  series,
  format = "number",
}: {
  data: Record<string, string | number>[]
  labelKey: string
  series: [Series, Series]
  format?: ValueFormat
}) {
  const height = Math.max(140, data.length * 52 + 16)
  return (
    <div>
      <Legend series={series} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }} barGap={2}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey={labelKey} width={112} axisLine={false} {...axisProps} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={(props: TooltipContentProps<ValueType, NameType>) => {
                const row = props.payload?.[0]?.payload as Record<string, number | string> | undefined
                if (!props.active || !row) return null
                return (
                  <TooltipBox
                    title={String(row[labelKey])}
                    items={series.map((s, i) => ({ label: s.label, value: fmt(Number(row[s.key]), format), color: SLOT[i] }))}
                  />
                )
              }}
            />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={SLOT[i]}
                radius={[0, 4, 4, 0]}
                maxBarSize={16}
                isAnimationActive={false}
              >
                {i === 0 ? (
                  <LabelList
                    dataKey={s.key}
                    position="right"
                    className="fill-foreground text-xs"
                    formatter={(v) => formatNumber(Number(v))}
                  />
                ) : null}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
