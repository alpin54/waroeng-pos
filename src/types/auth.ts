export type AppRole = "owner" | "admin" | "cashier"

export type Profile = {
  id: string
  full_name: string
  phone: string | null
  role: AppRole
  is_active: boolean
  last_login_at: string | null
}

export type SessionUser = {
  id: string
  email: string | null
  profile: Profile
  outletIds: string[]
}

export const ROLE_LABELS: Record<AppRole, string> = {
  owner: "Owner",
  admin: "Admin",
  cashier: "Kasir",
}

export function canAccessPurchasing(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canAccessExpenses(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canAccessReports(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canManageProducts(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canManageInventory(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canApproveRefund(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canManageUsers(role: AppRole) {
  return role === "owner" || role === "admin"
}

export function canManageOwnerAccounts(role: AppRole) {
  return role === "owner"
}
