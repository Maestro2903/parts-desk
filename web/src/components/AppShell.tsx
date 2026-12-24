"use client";

import { cn } from "cn";
import {
  ChartNoAxesColumn,
  Inbox,
  LogIn,
  LogOut,
  MessageCircle,
  Package,
  Search,
  Users,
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
import { Logo } from "@/components/Logo";
import { CommandMenu } from "@/components/shop/CommandMenu";
import { SignIn } from "@/components/shop/SignIn";
import { ThemeButton } from "@/components/ThemeButton";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ApiError, loadQueue, loadShopParts, signOut, whoAmI, type Part } from "@/lib/api";

/** "shop": signed-in staff. "own": a visitor with their own orders. "none": no chat yet. */
type Scope = "own" | "shop" | "none";
type App = {
  /** Null until the server has said who this is. */
  scope: Scope | null;
  signedIn: boolean;
  failed: string | null;
  retry: () => Promise<void>;
  /** Parts that can be ordered. */
  parts: Part[] | null;
  /** The same, plus archived parts for staff. */
  everyPart: Part[] | null;
  partsFailed: boolean;
  reloadParts: () => void;
  setPart: (part: Part) => void;
  waiting: number;
  setWaiting: (count: number) => void;
  account: () => void;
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

type NavItem = { href: string; label: string; icon: LucideIcon; staff?: boolean };
const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Shop",
    items: [
      { href: "/shop", label: "Orders", icon: Inbox },
      { href: "/shop/overview", label: "Overview", icon: ChartNoAxesColumn },
      { href: "/shop/stock", label: "Stock", icon: Package },
      { href: "/shop/customers", label: "Customers", icon: Users, staff: true },
    ],
  },
  { heading: "Customer", items: [{ href: "/chat", label: "Chat", icon: MessageCircle }] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const inShop = path.startsWith("/shop");
  const [scope, setScope] = useState<Scope | null>(null);
  // Goes up on sign in and out, so each page starts fresh with what that person may see.
  const [session, setSession] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [everyPart, setEveryPart] = useState<Part[] | null>(null);
  const parts = useMemo(() => everyPart && everyPart.filter((part) => part.active), [everyPart]);
  const [partsFailed, setPartsFailed] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const [menu, setMenu] = useState(false);

  // Only the newest check counts. A slow older one must not undo a sign-in made meanwhile.
  const checks = useRef(0);
  const check = useCallback(async () => {
    const turn = ++checks.current;
    setFailed(null);
    let found: Scope;
    try {
      found = (await whoAmI()).scope;
    } catch (problem) {
      if (!(problem instanceof ApiError) || problem.status !== 401) {
        if (turn !== checks.current) return;
        setFailed(problem instanceof Error ? problem.message : "The shop didn't load.");
        return;
      }
      // A refused staff cookie is cleared by our /api route, so the second try is as a visitor.
      found = (await whoAmI().catch(() => null))?.scope ?? "none";
    }
    if (turn !== checks.current) return;
    setScope(found);
    if (found === "none") setWaiting(0);
    else {
      loadQueue("awaiting_approval", "", 1, 1).then(
        (queue) => setWaiting(queue.counts.awaiting_approval ?? 0),
        () => {},
      );
    }
  }, []);

  const reloadParts = useCallback(() => {
    setPartsFailed(false);
    loadShopParts().then(setEveryPart, () => setPartsFailed(true));
  }, []);

  // Chatting can create or change the visitor's orders, so look again on the way in and out.
  // Someone with no orders may have just sent one, so show loading rather than the old answer.
  useEffect(() => {
    setScope((now) => (now === "none" ? null : now));
    void check();
  }, [check, inShop]);
  // What a part shows depends on who is asking, so wait to know, and ask again after signing in.
  const known = scope !== null || failed !== null;
  const staff = scope === "shop";
  useEffect(() => {
    if (known) reloadParts();
  }, [known, staff, reloadParts]);

  const restart = useCallback(async () => {
    await check();
    setSession((now) => now + 1);
  }, [check]);

  const account = useCallback(() => {
    if (scope === "shop") void signOut().then(restart);
    else setSigningIn(true);
  }, [scope, restart]);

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
      scope,
      signedIn: scope === "shop",
      failed,
      retry: check,
      parts,
      everyPart,
      partsFailed,
      reloadParts,
      setPart: (part) =>
        setEveryPart((now) => now && now.map((old) => (old.id === part.id ? part : old))),
      waiting,
      setWaiting,
      account,
      openMenu: () => setMenu(true),
    }),
    [scope, failed, check, parts, everyPart, partsFailed, reloadParts, waiting, account],
  );

  return (
    <AppContext.Provider value={app}>
      <div className="flex h-dvh flex-col lg:flex-row">
        <aside
          aria-label="Sidebar"
          className="hidden w-56 shrink-0 flex-col overflow-hidden p-3 transition-[width] duration-200 ease-out lg:flex mini:w-[3.75rem]"
        >
          <Link
            href="/"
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
                    .filter((item) => staff || !item.staff)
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
                          {item.href === "/shop" && waiting > 0 && (
                            <>
                              <span className="ml-auto text-[0.8125rem] tabular-nums mini:sr-only">
                                {waiting}
                                <span className="sr-only"> waiting</span>
                              </span>
                              <span
                                className="absolute top-1.5 right-1.5 hidden size-2 rounded-full bg-[#3b82f6] ring-2 ring-canvas mini:block"
                                aria-hidden="true"
                              />
                            </>
                          )}
                        </Link>
                      </Hint>
                    ))}
                </div>
              </div>
            ))}
          </nav>
          <div className="mt-auto">
            {scope !== null && scope !== "shop" && (
              <p className="mb-3 w-50 px-2.5 text-[0.8125rem] leading-relaxed text-muted-foreground mini:hidden">
                Try both sides: order in the chat, then approve it as the shop.
              </p>
            )}
            <div className="flex mini:flex-col-reverse">
              <Hint label={scope === "shop" ? "Sign out" : "Staff sign in"}>
                <Button
                  variant="ghost"
                  onClick={account}
                  aria-label={scope === "shop" ? "Sign out" : "Staff sign in"}
                  className="flex-1 justify-start gap-2.5 px-2.5! text-muted-foreground mini:flex-none"
                >
                  {scope === "shop" ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
                  <span className="mini:hidden">
                    {scope === "shop" ? "Sign out" : "Staff sign in"}
                  </span>
                </Button>
              </Hint>
              <ThemeButton className="text-muted-foreground" />
            </div>
          </div>
        </aside>

        <div
          key={session}
          className="min-h-0 min-w-0 flex-1 overflow-hidden bg-card lg:my-2 lg:mr-2 lg:rounded-xl lg:shadow-card"
        >
          {children}
        </div>

        <nav
          aria-label="Main"
          className="flex shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {NAV.flatMap((group) => group.items)
            .filter((item) => staff || !item.staff)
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
        parts={parts ?? []}
        signedIn={scope === "shop"}
        onAccount={account}
        go={(href) => router.push(href)}
      />
      <SignIn
        open={signingIn}
        onClose={() => setSigningIn(false)}
        onDone={() => {
          setSigningIn(false);
          void restart();
        }}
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
