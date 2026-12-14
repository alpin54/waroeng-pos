import { Bell } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { UserMenu } from "@/components/layout/user-menu"
import { OutletSwitcher, type OutletOption } from "@/components/layout/outlet-switcher"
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
      <Button variant="ghost" size="icon" aria-label="Notifikasi">
        <Bell className="size-4" />
      </Button>
      <ThemeToggle />
      <Separator orientation="vertical" className="h-5" />
      <UserMenu fullName={fullName} role={role} />
    </header>
  )
}
