"use server"

import { revalidatePath } from "next/cache"

import { assertOutletAccess, assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { one } from "@/lib/utils"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { checkoutSchema, type CheckoutInput } from "@/lib/validations/pos"
import type { OrderType } from "@/stores/pos-cart-store"
import { PAYMENT_TYPE_LABELS, type ReceiptData } from "./types"

const RESTAURANT_NAME = process.env.NEXT_PUBLIC_RESTAURANT_NAME ?? "Ayam Penyet"

export async function checkoutSale(input: CheckoutInput): Promise<ActionResult<ReceiptData>> {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin", "cashier"])

  const parsed = checkoutSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data transaksi tidak valid" }
  }
  const data = parsed.data

  try {
    assertOutletAccess(session, data.outlet_id)
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }

  const supabase = await createClient()
  const { data: result, error } = await supabase.rpc("checkout_sale", {
    p_payload: {
      outlet_id: data.outlet_id,
      shift_id: data.shift_id,
      idempotency_key: data.idempotency_key,
      order_type: data.order_type,
      table_number: data.order_type === "dine_in" ? data.table_number : "",
      order_notes: data.order_notes,
      discount: data.discount,
      tax: 0,
      service_charge: 0,
      cash_received: data.payment_type === "cash" ? data.cash_received : null,
      payments: [
        {
          payment_method: data.payment_type,
          amount: data.amount,
          reference_number: data.payment_reference,
        },
      ],
      items: data.items,
    },
  })

  if (error) {
    const message = toUserMessage(error)
    return {
      ok: false,
      error: message.startsWith("Total pembayaran")
        ? "Harga produk berubah sejak halaman dibuka. Muat ulang POS lalu ulangi transaksi."
        : message,
    }
  }

  const saleId = (result as { sale_id: string }).sale_id
  revalidatePath("/pos")

  const receipt = await loadReceipt(saleId)
  if (!receipt) {
    // Sale is saved; only the receipt lookup failed. Never report failure here,
    // or the cashier might charge the customer twice.
    return {
      ok: false,
      error: `Transaksi ${(result as { invoice_number?: string }).invoice_number ?? ""} tersimpan, tetapi struk gagal dimuat. Cetak ulang dari Riwayat Penjualan.`,
    }
  }
  return { ok: true, data: receipt }
}

type RawSale = {
  invoice_number: string
  sold_at: string
  order_type: OrderType
  table_number: string | null
  subtotal: number | string
  discount: number | string
  tax: number | string
  service_charge: number | string
  grand_total: number | string
  cash_received: number | string | null
  change_amount: number | string | null
  cashier_id: string
  outlets:
    | { name: string; address: string | null; phone: string | null; receipt_footer_message: string | null }
    | { name: string; address: string | null; phone: string | null; receipt_footer_message: string | null }[]
    | null
  sale_items: {
    product_name_snapshot: string
    quantity: number | string
    unit_price: number | string
    discount: number | string
    line_total: number | string
    notes: string | null
    created_at: string
  }[]
  sale_payments: { payment_method: keyof typeof PAYMENT_TYPE_LABELS; amount: number | string; reference_number: string | null }[]
}

/** Builds receipt data from the stored sale (authoritative values). */
export async function loadReceipt(saleId: string): Promise<ReceiptData | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("sales")
    .select(
      `invoice_number, sold_at, order_type, table_number, subtotal, discount, tax, service_charge,
       grand_total, cash_received, change_amount, cashier_id,
       outlets(name, address, phone, receipt_footer_message),
       sale_items(product_name_snapshot, quantity, unit_price, discount, line_total, notes, created_at),
       sale_payments(payment_method, amount, reference_number)`
    )
    .eq("id", saleId)
    .single()

  if (error || !data) return null
  const sale = data as RawSale

  // v_staff_names: cashiers may not read other profiles, but receipts need the name.
  const [{ data: cashier }, { data: nameSetting }] = await Promise.all([
    supabase.from("v_staff_names").select("full_name").eq("id", sale.cashier_id).maybeSingle(),
    supabase.from("app_settings").select("value").eq("key", "business.name").maybeSingle(),
  ])
  const outlet = one(sale.outlets)

  return {
    restaurantName:
      typeof nameSetting?.value === "string" && nameSetting.value.trim() ? nameSetting.value : RESTAURANT_NAME,
    outletName: outlet?.name ?? "",
    outletAddress: outlet?.address ?? null,
    outletPhone: outlet?.phone ?? null,
    invoiceNumber: sale.invoice_number,
    soldAt: sale.sold_at,
    cashierName: cashier?.full_name ?? "-",
    orderType: sale.order_type,
    tableNumber: sale.table_number,
    items: [...sale.sale_items]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((item) => ({
        name: item.product_name_snapshot,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unit_price),
        discount: Number(item.discount),
        lineTotal: Number(item.line_total),
        notes: item.notes,
      })),
    subtotal: Number(sale.subtotal),
    discount: Number(sale.discount),
    tax: Number(sale.tax),
    serviceCharge: Number(sale.service_charge),
    grandTotal: Number(sale.grand_total),
    payments: sale.sale_payments.map((p) => ({
      method: PAYMENT_TYPE_LABELS[p.payment_method] ?? p.payment_method,
      amount: Number(p.amount),
      reference: p.reference_number,
    })),
    cashReceived: sale.cash_received === null ? null : Number(sale.cash_received),
    change: sale.change_amount === null ? null : Number(sale.change_amount),
    footer: outlet?.receipt_footer_message ?? null,
  }
}
