import { Card, CardContent } from "@/components/ui/card"

export function SummaryCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="gap-0 py-4">
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tracking-tight">{value}</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  )
}
