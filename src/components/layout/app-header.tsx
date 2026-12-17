import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { UserMenu } from "@/components/layout/user-menu"
import { OutletSwitcher, type OutletOption } from "@/components/layout/outlet-switcher"
import { NotificationBell } from "@/features/notifications/notification-bell"
import type { AppRole } from "@/types/auth"

export function AppHeader({
  fullName,
  role,
  outlets,
}: {
  fullName: string
  role: AppRole
  outlets: OutletOption[]
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
      <SidebarTrigger />
      <Separator orientation="vertical" className="h-5" />
      <div className="flex-1" />
      <OutletSwitcher outlets={outlets} allowAll={role === "owner"} />
      <NotificationBell />
      <ThemeToggle />
      <Separator orientation="vertical" className="h-5" />
      <UserMenu fullName={fullName} role={role} />
    </header>
  )
}
