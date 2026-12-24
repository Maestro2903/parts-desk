"use client";

import { cn } from "cn";
import {
  Bell,
  ChartNoAxesColumn,
  ExternalLink,
  Inbox,
  LogOut,
  MessageCircle,
  Package,
  ReceiptText,
  Search,
  UserRoundCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { CommandMenu } from "@/components/shop/CommandMenu";
import { ThemeButton } from "@/components/ThemeButton";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { loadAlerts, loadMe, loadQueue, loadShopParts, signOut, type Part } from "@/lib/api";
import { CHAT_URL } from "@/lib/site";

type App = {
  /** Parts that can be ordered. */
  parts: Part[] | null;
  /** The same, plus archived parts. */
  everyPart: Part[] | null;
  partsFailed: boolean;
  reloadParts: () => void;
  setPart: (part: Part) => void;
  waiting: number;
  setWaiting: (count: number) => void;
  /** Open alerts. */
  problems: number;
  setProblems: (count: number) => void;
  /** Can open Bill setup and Team. */
  owner: boolean;
  leave: () => void;
  openMenu: () => void;
};
const AppContext = createContext<App | null>(null);
export const useApp = () => {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp needs AppShell");
  return app;
};

export const toggleSidebar = () => {
  const root = document.documentElement;
  const mini = root.dataset.sidebar !== "mini";
  if (mini) root.dataset.sidebar = "mini";
  else delete root.dataset.sidebar;
  try {
    localStorage.setItem("sidebar", mini ? "mini" : "full");
  } catch {
    // Private windows can refuse storage. The sidebar still works for this visit.
  }
};

/** On a phone, `extra` pages are in the "More" menu instead of the bar. */
type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  extra?: boolean;
  /** Hidden from staff. The server refuses them too. */
  owner?: boolean;
};
const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Shop",
    items: [
      { href: "/shop", label: "Orders", icon: Inbox },
      { href: "/shop/overview", label: "Overview", icon: ChartNoAxesColumn },
      { href: "/shop/stock", label: "Stock", icon: Package },
      { href: "/shop/payments", label: "Payments", icon: Wallet },
      { href: "/shop/customers", label: "Customers", icon: Users },
    ],
  },
  {
    heading: "Setup",
    items: [
      { href: "/shop/billing", label: "Bill setup", icon: ReceiptText, extra: true, owner: true },
      { href: "/shop/team", label: "Team", icon: UserRoundCog, extra: true, owner: true },
      { href: "/shop/alerts", label: "Alerts", icon: Bell, extra: true },
      { href: "/shop/whatsapp", label: "WhatsApp", icon: MessageCircle, extra: true },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [everyPart, setEveryPart] = useState<Part[] | null>(null);
  const parts = useMemo(() => everyPart && everyPart.filter((part) => part.active), [everyPart]);
  const [partsFailed, setPartsFailed] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [problems, setProblems] = useState(0);
  const [menu, setMenu] = useState(false);
  const [me, setMe] = useState<{ name: string; owner: boolean } | null>(null);

  const reloadParts = useCallback(() => {
    setPartsFailed(false);
    loadShopParts().then(setEveryPart, () => setPartsFailed(true));
  }, []);

  useEffect(() => {
    reloadParts();
    loadMe().then(setMe, () => {});
    loadQueue("awaiting_approval", "", 1, 1).then(
      (queue) => setWaiting(queue.counts.awaiting_approval ?? 0),
      () => {},
    );
    loadAlerts().then(
      (found) => setProblems(found.now.length),
      () => {},
    );
  }, [reloadParts]);

  const leave = useCallback(() => {
    void signOut().then(
      () => window.location.assign("/login"),
      () => toast.error("Couldn't sign out. Check your connection and try again."),
    );
  }, []);

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "k") setMenu((open) => !open);
    else if (key === "b") toggleSidebar();
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const app = useMemo<App>(
    () => ({
      parts,
      everyPart,
      partsFailed,
      reloadParts,
      setPart: (part) =>
        setEveryPart((now) => now && now.map((old) => (old.id === part.id ? part : old))),
      waiting,
      setWaiting,
      problems,
      setProblems,
      owner: me?.owner ?? false,
      leave,
      openMenu: () => setMenu(true),
    }),
    [parts, everyPart, partsFailed, reloadParts, waiting, problems, me, leave],
  );

  return (
    <AppContext.Provider value={app}>
      <div className="flex h-dvh flex-col lg:flex-row">
        <aside
          aria-label="Sidebar"
          className="hidden w-56 shrink-0 flex-col overflow-hidden p-3 transition-[width] duration-200 ease-out lg:flex mini:w-[3.75rem]"
        >
          <Link
            href="/shop"
            className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-1 text-[0.9375rem] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo className="size-7 shrink-0" />
            <span className="mini:hidden">Parts Desk</span>
          </Link>
          <Hint label="Go to">
            <button
              type="button"
              onClick={() => setMenu(true)}
              aria-label="Go to"
              className="mt-3 flex h-9 shrink-0 items-center gap-2.5 rounded-lg bg-card px-2.5 text-muted-foreground shadow-control transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <span className="mini:hidden">Go to</span>
              <Kbd className="ml-auto mini:hidden">⌘K</Kbd>
            </button>
          </Hint>
          <nav aria-label="Main">
            {NAV.map((group) => (
              <div key={group.heading} className="mt-5 mini:mt-3 mini:border-t mini:pt-3">
                <h2 className="mb-1 px-2.5 text-xs font-medium text-muted-foreground mini:sr-only">
                  {group.heading}
                </h2>
                <div className="space-y-0.5">
                  {group.items
                    .filter((item) => !item.owner || me?.owner)
                    .map((item) => (
                      <Hint key={item.href} label={item.label}>
                        <Link
                          href={item.href}
                          aria-current={path === item.href ? "page" : undefined}
                          className={cn(
                            "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                            path === item.href && "bg-card text-foreground shadow-card",
                          )}
                        >
                          <item.icon className="size-4 shrink-0" aria-hidden="true" />
                          <span className="mini:sr-only">{item.label}</span>
                          <Count
                            n={
                              item.href === "/shop"
                                ? waiting
                                : item.href === "/shop/alerts"
                                  ? problems
                                  : 0
                            }
                            word={item.href === "/shop" ? "waiting" : "to look at"}
                          />
                        </Link>
                      </Hint>
                    ))}
                </div>
              </div>
            ))}
          </nav>
          <div className="mt-auto">
            <Hint label="Open the customer chat">
              <a
                href={CHAT_URL}
                target="_blank"
                rel="noreferrer"
                className="mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                <span className="mini:sr-only">Customer chat</span>
              </a>
            </Hint>
            <div className="flex mini:flex-col-reverse">
              <Hint label="Sign out">
                <Button
                  variant="ghost"
                  onClick={leave}
                  aria-label="Sign out"
                  className="flex-1 justify-start gap-2.5 px-2.5! text-muted-foreground mini:flex-none"
                >
                  <LogOut aria-hidden="true" />
                  <span className="truncate mini:hidden">
                    Sign out{me && !me.owner && ` ${me.name}`}
                  </span>
                </Button>
              </Hint>
              <ThemeButton className="text-muted-foreground" />
            </div>
          </div>
        </aside>

        <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-card lg:my-2 lg:mr-2 lg:rounded-xl lg:shadow-card">
          {children}
        </div>

        <nav
          aria-label="Main"
          className="flex shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {NAV.flatMap((group) => group.items)
            .filter((item) => !item.extra)
            .map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={path === item.href ? "page" : undefined}
                className={cn(
                  "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted-foreground outline-none focus-visible:bg-accent",
                  path === item.href && "text-foreground",
                )}
              >
                <item.icon
                  className="size-5"
                  strokeWidth={path === item.href ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                {item.label}
                {item.href === "/shop" && waiting > 0 && ` (${waiting})`}
              </Link>
            ))}
        </nav>
      </div>

      <CommandMenu
        open={menu}
        onOpenChange={setMenu}
        owner={me?.owner ?? false}
        parts={parts ?? []}
        onLeave={leave}
        go={(href) => router.push(href)}
      />
    </AppContext.Provider>
  );
}

/** Names an icon while the sidebar is shrunk. Labels are visible otherwise, so it stays hidden. */
function Hint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" className="hidden mini:block">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** A number beside the label, or a dot when the sidebar is narrow. */
function Count({ n, word }: { n: number; word: string }) {
  if (!n) return null;
  return (
    <>
      <span className="ml-auto text-[0.8125rem] tabular-nums mini:sr-only">
        {n}
        <span className="sr-only"> {word}</span>
      </span>
      <span
        className="absolute top-1.5 right-1.5 hidden size-2 rounded-full bg-[#3b82f6] ring-2 ring-canvas mini:block"
        aria-hidden="true"
      />
    </>
  );
}
