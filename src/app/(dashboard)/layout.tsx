import { getSessionUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { AppHeader } from "@/components/layout/app-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser()
  const supabase = await createClient()

  const outletQuery = supabase
    .from("outlets")
    .select("id, code, name")
    .eq("is_active", true)
    .order("code")

  const { data: outlets } =
    session.profile.role === "owner"
      ? await outletQuery
      : await outletQuery.in("id", session.outletIds.length > 0 ? session.outletIds : ["00000000-0000-0000-0000-000000000000"])

  return (
    <SidebarProvider>
      <div className="contents print:hidden">
        <AppSidebar role={session.profile.role} />
      </div>
      <SidebarInset>
        <div className="contents print:hidden">
          <AppHeader fullName={session.profile.full_name} role={session.profile.role} outlets={outlets ?? []} />
        </div>
        <main className="flex-1 overflow-auto p-4 md:p-6 print:overflow-visible print:p-0">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  )
}
