// Shapes returned by the report RPCs in migration 0026. Numeric values may
// arrive as strings from PostgREST; convert with Number() before use.

type Num = number | string

export type FinancialTotals = {
  gross_sales: Num
  discounts: Num
  sales_returns: Num
  refund_count: number
  net_sales: Num
  tax: Num
  service_charge: Num
  transactions: number
  average_transaction: Num
  cogs_sold: Num
  cogs_returned: Num
  cogs: Num
  gross_profit: Num
  gross_margin_pct: Num | null
  operating_expenses: Num
  inventory_losses: Num
  loss_waste: Num
  loss_stock_adjustment: Num
  loss_chicken_processing: Num
  loss_void_not_restocked: Num
  void_count: number
  operating_profit: Num
  includes_central: boolean
}

export type TimeseriesRow = {
  bucket: string
  gross_sales: Num
  net_sales: Num
  transactions: number
  cogs: Num
  gross_profit: Num
  expenses: Num
  losses: Num
  operating_profit: Num
}

export type BreakdownDimension = "product" | "category" | "order_type" | "cashier" | "outlet" | "payment_method"

export type BreakdownRow = {
  key: string
  label: string
  transactions: number
  quantity: Num | null
  gross_sales: Num
  discounts: Num
  returns: Num
  net_sales: Num
  cogs: Num | null
  gross_profit: Num | null
}

export type CashFlowRow = {
  direction: "in" | "out"
  source: "sales" | "refunds" | "purchases" | "expenses"
  method: string
  amount: Num
}

export type CashFlowReport = {
  rows: CashFlowRow[]
  cash_in: Num
  cash_out: Num
  net_cash_flow: Num
  includes_central: boolean
}
