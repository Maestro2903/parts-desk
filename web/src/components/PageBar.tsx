"use client";

import {
  Bell,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Moon,
  PanelLeft,
  ReceiptText,
  Search,
  UserRoundCog,
} from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { toggleSidebar, useApp } from "@/components/AppShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The slim bar on top of every screen: where you are on the left, what you can do on the right. */
export function PageBar(props: { title: string; note?: string; children?: React.ReactNode }) {
  const { leave, openMenu, owner, problems } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 lg:px-4">
      <Link href="/shop" aria-label="Orders" className="mr-1 rounded-lg lg:hidden">
        <Logo />
      </Link>
      <Button
        variant="ghost"
        size="icon"
        onClick={toggleSidebar}
        aria-label="Show or hide the sidebar labels"
        className="-ml-1.5 hidden text-muted-foreground lg:inline-flex"
      >
        <PanelLeft aria-hidden="true" />
      </Button>
      <span className="mr-1.5 hidden h-4 w-px bg-border lg:block" aria-hidden="true" />
      <h1 className="truncate text-[0.9375rem] font-semibold">{props.title}</h1>
      {props.note && (
        <p className="truncate text-[0.8125rem] text-muted-foreground max-sm:hidden">
          {props.note}
        </p>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {props.children}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More" className="lg:hidden">
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={openMenu}>
              <Search aria-hidden="true" />
              Go to
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              <Moon aria-hidden="true" />
              Switch to {resolvedTheme === "dark" ? "light" : "dark"}
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/shop/alerts">
                <Bell aria-hidden="true" />
                Alerts{problems > 0 && ` (${problems})`}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/shop/whatsapp">
                <MessageCircle aria-hidden="true" />
                WhatsApp
              </Link>
            </DropdownMenuItem>
            {owner && (
              <>
                <DropdownMenuItem asChild>
                  <Link href="/shop/billing">
                    <ReceiptText aria-hidden="true" />
                    Bill setup
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/shop/team">
                    <UserRoundCog aria-hidden="true" />
                    Team
                  </Link>
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem onSelect={leave}>
              <LogOut aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
