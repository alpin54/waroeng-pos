import "server-only"

import type { createClient } from "@/lib/supabase/server"
import type { SessionUser } from "@/types/auth"
import type { ManagedLocation } from "./types"

type Supabase = Awaited<ReturnType<typeof createClient>>

type RawLocation = {
  id: string
  name: string
  type: string
  outlet_id: string | null
  outlets: { is_central_warehouse: boolean } | { is_central_warehouse: boolean }[] | null
}

/**
 * Active locations whose stock the user manages. Mirrors the database's
 * auth_can_manage_location (owner: all; admin: assigned outlets plus
 * central locations). Only used to build pickers; every write is
 * re-checked by the RPC and every read by RLS.
 */
export async function manageableLocations(supabase: Supabase, session: SessionUser): Promise<ManagedLocation[]> {
  const { data } = await supabase
    .from("inventory_locations")
    .select("id, name, type, outlet_id, outlets(is_central_warehouse)")
    .eq("is_active", true)
    .order("name")
  const rows = (data ?? []) as RawLocation[]
  const isOwner = session.profile.role === "owner"
  return rows
    .filter((l) => {
      if (isOwner || !l.outlet_id) return true
      const outlet = Array.isArray(l.outlets) ? l.outlets[0] : l.outlets
      return Boolean(outlet?.is_central_warehouse) || session.outletIds.includes(l.outlet_id)
    })
    .map(({ id, name, type }) => ({ id, name, type }))
}
