import "server-only"

import { redirect } from "next/navigation"

import { createClient } from "@/lib/supabase/server"
import type { AppRole, Profile, SessionUser } from "@/types/auth"

/**
 * Resolves the current authenticated user, their profile (role) and
 * assigned outlet ids. Redirects to /login when there is no session, so
 * every server component/action that calls this is implicitly protected
 * regardless of middleware.
 */
export async function getSessionUser(): Promise<SessionUser> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, full_name, phone, role, is_active, last_login_at")
    .eq("id", user.id)
    .single()

  if (error || !profile || !profile.is_active) {
    redirect("/login")
  }

  const { data: outlets } = await supabase
    .from("user_outlets")
    .select("outlet_id")
    .eq("user_id", user.id)

  return {
    id: user.id,
    email: user.email ?? null,
    profile: profile as Profile,
    outletIds: (outlets ?? []).map((o) => o.outlet_id as string),
  }
}

export function assertRole(session: SessionUser, allowed: AppRole[]) {
  if (!allowed.includes(session.profile.role)) {
    throw new Error("Anda tidak memiliki izin untuk melakukan tindakan ini.")
  }
}

export function assertOutletAccess(session: SessionUser, outletId: string) {
  if (session.profile.role === "owner") return
  if (!session.outletIds.includes(outletId)) {
    throw new Error("Anda tidak memiliki akses ke outlet ini.")
  }
}
