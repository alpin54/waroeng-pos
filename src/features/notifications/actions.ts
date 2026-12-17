"use server"

import { createClient } from "@/lib/supabase/server"
import type { ActionResult } from "@/lib/utils/errors"

import { parseNotifications, type NotificationItem } from "./parse"

// Polled by the header bell. The RPC itself checks the session and scopes
// every count to the caller's role and outlets; no redirect here so an
// expired session simply shows nothing until the next navigation.
export async function getNotifications(): Promise<ActionResult<NotificationItem[]>> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("my_notifications")
  if (error) return { ok: false, error: "Notifikasi gagal dimuat" }
  return { ok: true, data: parseNotifications(data) }
}
