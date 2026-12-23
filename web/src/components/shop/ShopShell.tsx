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
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Logo } from "@/components/Logo";
import { CommandMenu } from "@/components/shop/CommandMenu";
import { SignIn } from "@/components/shop/SignIn";
import { ThemeButton } from "@/components/ThemeButton";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, loadParts, sendMessage, signOut, whoAmI, type Part } from "@/lib/api";

type Scope = "own" | "shop";
type Shop = {
  scope: Scope;
  parts: Part[] | null;
  reloadParts: () => void;
  setPart: (part: Part) => void;
  waiting: number;
  setWaiting: (count: number) => void;
  signIn: () => void;
};
const ShopContext = createContext<Shop | null>(null);
export const useShop = () => {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error("useShop needs ShopShell");
  return shop;
};

const NAV = [
  { href: "/shop", label: "Orders", icon: Inbox },
  { href: "/shop/overview", label: "Overview", icon: ChartNoAxesColumn },
  { href: "/shop/stock", label: "Stock", icon: Package },
];

export function ShopShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [scope, setScope] = useState<Scope | "none" | null>(null);
  const [session, setSession] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [parts, setParts] = useState<Part[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const [menu, setMenu] = useState(false);

  const start = useCallback(async () => {
    setFailed(null);
    try {
      setScope((await whoAmI()).scope);
    } catch (problem) {
      if (!(problem instanceof ApiError) || problem.status !== 401) {
        setFailed(problem instanceof Error ? problem.message : "The shop didn't load.");
        return;
      }
      // An old staff cookie must not lock a visitor out of their own orders.
      await signOut().catch(() => {});
      setScope((await whoAmI().catch(() => null))?.scope ?? "none");
    }
    setWaiting(0);
    setSession((now) => now + 1);
  }, []);

  const reloadParts = useCallback(() => {
    loadParts().then(setParts, () => {});
  }, []);

  useEffect(() => {
    void start();
    reloadParts();
  }, [start, reloadParts]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setMenu((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shop = useMemo<Shop | null>(
    () =>
      scope === "own" || scope === "shop"
        ? {
            scope,
            parts,
            reloadParts,
            setPart: (part) =>
              setParts((now) => now && now.map((old) => (old.id === part.id ? part : old))),
            waiting,
            setWaiting,
            signIn: () => setSigningIn(true),
          }
        : null,
    [scope, parts, reloadParts, waiting],
  );

  const account = () => (scope === "shop" ? void signOut().then(start) : setSigningIn(true));

  return (
    <div className="flex h-dvh flex-col lg:flex-row">
      <aside className="hidden w-56 shrink-0 flex-col p-3 lg:flex">
        <Link
          href="/"
          className="flex h-11 items-center gap-2.5 rounded-lg px-2 text-[0.9375rem] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo />
          Parts Desk
        </Link>
        <button
          type="button"
          onClick={() => setMenu(true)}
          className="mt-3 flex h-9 items-center gap-2 rounded-lg bg-card px-2.5 text-muted-foreground shadow-control transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="size-4" aria-hidden="true" />
          Go to
          <Kbd className="ml-auto">⌘K</Kbd>
        </button>
        <nav aria-label="Shop" className="mt-4 space-y-0.5">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={path === item.href ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                path === item.href && "bg-card text-foreground shadow-card",
              )}
            >
              <item.icon className="size-4" aria-hidden="true" />
              {item.label}
              {item.href === "/shop" && waiting > 0 && (
                <span className="ml-auto text-[0.8125rem] tabular-nums">{waiting}</span>
              )}
            </Link>
          ))}
        </nav>
        <div className="mt-auto space-y-0.5">
          {scope === "own" && (
            <p className="mb-3 rounded-lg px-2.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
              You're trying the shop side with your own demo orders.
            </p>
          )}
          <Button
            asChild
            variant="ghost"
            className="w-full justify-start px-2.5 text-muted-foreground"
          >
            <Link href="/chat">
              <MessageCircle aria-hidden="true" />
              Customer chat
            </Link>
          </Button>
          <div className="flex">
            <Button
              variant="ghost"
              onClick={account}
              className="flex-1 justify-start px-2.5 text-muted-foreground"
            >
              {scope === "shop" ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
              {scope === "shop" ? "Sign out" : "Staff sign in"}
            </Button>
            <ThemeButton className="text-muted-foreground" />
          </div>
        </div>
      </aside>

      <header className="flex h-13 shrink-0 items-center justify-between px-3 lg:hidden">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <Logo />
          Parts Desk
        </Link>
        <div className="flex">
          <Button asChild variant="ghost" size="icon">
            <Link href="/chat" aria-label="Customer chat">
              <MessageCircle aria-hidden="true" />
            </Link>
          </Button>
          <ThemeButton />
          <Button
            variant="ghost"
            size="icon"
            onClick={account}
            aria-label={scope === "shop" ? "Sign out" : "Staff sign in"}
          >
            {scope === "shop" ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
          </Button>
        </div>
      </header>

      <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-card shadow-card lg:my-2 lg:mr-2 lg:rounded-xl">
        {failed ? (
          <div
            role="alert"
            className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center"
          >
            <p>{failed}</p>
            <Button variant="outline" onClick={() => void start()}>
              Try again
            </Button>
          </div>
        ) : scope === null ? (
          <div
            role="status"
            aria-label="Loading the shop"
            className="grid h-full gap-4 p-5 lg:grid-cols-[17rem_1fr]"
          >
            <div className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-18" />
              ))}
            </div>
            <Skeleton className="hidden h-80 lg:block" />
          </div>
        ) : shop ? (
          <ShopContext.Provider key={session} value={shop}>
            {children}
          </ShopContext.Provider>
        ) : (
          <Welcome onSignIn={() => setSigningIn(true)} onReady={start} />
        )}
      </div>

      <nav
        aria-label="Shop"
        className="flex shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {NAV.map((item) => (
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
          void start();
        }}
      />
    </div>
  );
}

function Welcome(props: { onSignIn: () => void; onReady: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sample = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendMessage(
        0,
        crypto.randomUUID(),
        "anna pulsar 150 ku brake pad rendu venum, activa horn 1",
      );
      await props.onReady();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return (
    <main className="flex h-full flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl leading-tight font-semibold text-balance">
          Approve an order from the shop's side
        </h1>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
          Start with a sample order, or send your own from the customer chat. You'll only see your
          own demo orders here.
        </p>
        {error && (
          <p role="alert" className="mt-4 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button disabled={busy} onClick={() => void sample()} className="h-10">
            {busy ? "Making the order" : "Use a sample order"}
          </Button>
          <Button asChild variant="outline" className="h-10">
            <Link href="/chat">Open the customer chat</Link>
          </Button>
          <Button variant="ghost" onClick={props.onSignIn} className="h-10">
            Staff sign in
          </Button>
        </div>
      </div>
    </main>
  );
}
