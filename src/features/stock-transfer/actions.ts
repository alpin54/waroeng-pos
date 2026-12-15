"use server"

import { revalidatePath } from "next/cache"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import {
  stockTransferCancelSchema,
  stockTransferReceiveSchema,
  stockTransferSchema,
  type StockTransferCancelInput,
  type StockTransferInput,
  type StockTransferReceiveInput,
} from "@/lib/validations/stock-transfer"

const PATH = "/inventory/transfers"

async function authorize() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return createClient()
}

export async function createStockTransfer(
  input: StockTransferInput
): Promise<ActionResult<{ transfer_number: string; status: string }>> {
  const parsed = stockTransferSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("create_stock_transfer", {
    p_payload: {
      transfer_date: parsed.data.transfer_date,
      source_location_id: parsed.data.source_location_id,
      destination_location_id: parsed.data.destination_location_id,
      notes: parsed.data.notes,
      dispatch: parsed.data.dispatch,
      items: parsed.data.items,
    },
  })

  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath(PATH)
  return { ok: true, data: data as { transfer_number: string; status: string } }
}

export async function dispatchStockTransfer(transferId: string): Promise<ActionResult> {
  const supabase = await authorize()
  const { error } = await supabase.rpc("dispatch_stock_transfer", { p_transfer_id: transferId })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath(PATH)
  return { ok: true, data: undefined }
}

export async function receiveStockTransfer(
  input: StockTransferReceiveInput
): Promise<ActionResult<{ shortage_value: number }>> {
  const parsed = stockTransferReceiveSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await authorize()
  const { data, error } = await supabase.rpc("receive_stock_transfer", {
    p_payload: {
      transfer_id: parsed.data.transfer_id,
      notes: parsed.data.notes,
      items: parsed.data.items.map((item) => ({
        transfer_item_id: item.transfer_item_id,
        quantity_received: item.quantity_received,
        notes: item.notes,
      })),
    },
  })

  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath(PATH)
  return { ok: true, data: { shortage_value: Number((data as { shortage_value?: number })?.shortage_value ?? 0) } }
}

export async function cancelStockTransfer(input: StockTransferCancelInput): Promise<ActionResult> {
  const parsed = stockTransferCancelSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
  }

  const supabase = await authorize()
  const { error } = await supabase.rpc("cancel_stock_transfer", {
    p_transfer_id: parsed.data.transfer_id,
    p_reason: parsed.data.reason,
  })
  if (error) return { ok: false, error: toUserMessage(error) }

  revalidatePath(PATH)
  return { ok: true, data: undefined }
}
