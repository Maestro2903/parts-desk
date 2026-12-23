"use client";

import { cn } from "cn";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatLine } from "@/components/ChatLine";
import { OrderSheet } from "@/components/shop/OrderSheet";
import { SignIn } from "@/components/shop/SignIn";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ApiError,
  approveOrder,
  declineOrder,
  loadOrder,
  loadParts,
  loadQueue,
  rupees,
  saveLines,
  signOut,
  when,
  whoAmI,
  type LineEdit,
  type OrderStatus,
  type Part,
  type Queue,
  type ShopMessage,
  type ShopOrder,
} from "@/lib/api";

const TABS: { id: OrderStatus; label: string; empty: string }[] = [
  { id: "awaiting_approval", label: "To approve", empty: "Nothing is waiting for approval." },
  { id: "confirmed", label: "Confirmed", empty: "No confirmed orders yet." },
  { id: "rejected", label: "Declined", empty: "No declined orders." },
];

type Scope = "own" | "shop" | "none";
type Opened = { order: ShopOrder; messages: ShopMessage[] };

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

export default function ShopDesk() {
  const [scope, setScope] = useState<Scope | null>(null);
  const [tab, setTab] = useState<OrderStatus>("awaiting_approval");
  const [queue, setQueue] = useState<Queue | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  // On phones the queue, the order and the chat are separate screens.
  const [pane, setPane] = useState<"queue" | "order" | "chat">("queue");
  const wanted = useRef<string | null>(null);
  const working = useRef(false);

  const refreshQueue = useCallback(async (status: OrderStatus) => {
    try {
      const found = await loadQueue(status);
      setQueue(found);
      setQueueError(null);
      return found;
    } catch (problem) {
      setQueueError(says(problem));
      return null;
    }
  }, []);

  const open = useCallback(async (id: string | null) => {
    wanted.current = id;
    setSelected(id);
    setError(null);
    if (!id) return setOpened(null);
    try {
      const found = await loadOrder(id);
      // Ignore a slow answer for an order that is no longer selected.
      if (wanted.current === id) setOpened(found);
    } catch (problem) {
      if (wanted.current === id) setError(says(problem));
    }
  }, []);

  const start = useCallback(async () => {
    setQueue(null);
    setQueueError(null);
    void open(null);
    setTab("awaiting_approval");
    setPane("queue");
    try {
      setScope((await whoAmI()).scope);
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) {
        // An old staff cookie must not lock a visitor out of their own orders.
        await signOut().catch(() => {});
        const again = await whoAmI().catch(() => null);
        setScope(again?.scope ?? "none");
        if (!again) return;
      } else {
        setQueueError(says(problem));
        return;
      }
    }
    const found = await refreshQueue("awaiting_approval");
    if (found?.orders[0]) void open(found.orders[0].id);
  }, [open, refreshQueue]);

  useEffect(() => {
    void start();
    loadParts().then(setParts, () => {});
  }, [start]);

  // Look for new orders while someone is actually using the page, then let the database rest.
  useEffect(() => {
    if (!scope || scope === "none") return;
    let active = Date.now();
    const touch = () => {
      active = Date.now();
    };
    const timer = setInterval(() => {
      if (document.hidden || working.current || Date.now() - active > 10 * 60_000) return;
      void refreshQueue(tab);
    }, 10_000);
    window.addEventListener("pointermove", touch);
    window.addEventListener("keydown", touch);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointermove", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [scope, tab, refreshQueue]);

  const switchTab = async (id: OrderStatus) => {
    setTab(id);
    setQueue((now) => now && { ...now, orders: [] });
    const found = await refreshQueue(id);
    void open(found?.orders[0]?.id ?? null);
  };

  /** Run one change on the open order. If it went stale, load the latest and say why. */
  const act = async (change: (order: ShopOrder) => Promise<ShopOrder>) => {
    if (!opened || working.current) return;
    const { order } = opened;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await change(order);
      setOpened((now) => (now?.order.id === next.id ? { ...now, order: next } : now));
      if (next.status !== order.status) {
        const latest = await loadOrder(next.id).catch(() => null);
        if (latest && wanted.current === next.id) setOpened(latest);
        loadParts().then(setParts, () => {});
      }
    } catch (problem) {
      const code = problem instanceof ApiError ? problem.code : undefined;
      if (code === "price_changed") {
        const lines = order.lines.map((l) => ({ line_id: l.id, part_id: l.part_id, qty: l.qty }));
        const fresh = await saveLines(order, lines).catch(() => null);
        if (fresh) setOpened((now) => now && { ...now, order: fresh });
      } else if (code) {
        const latest = await loadOrder(order.id).catch(() => null);
        if (latest && wanted.current === order.id) setOpened(latest);
      }
      setError(says(problem));
    } finally {
      working.current = false;
      setBusy(false);
      void refreshQueue(tab);
    }
  };

  const nextId = queue?.orders.find((order) => order.id !== selected)?.id;
  const count = (id: OrderStatus) => queue?.counts[id] ?? 0;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 bg-primary px-4 text-primary-foreground lg:px-6">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="text-lg font-bold whitespace-nowrap">Shop counter</h1>
          <p className="hidden truncate text-sm text-primary-foreground/85 md:block">
            {scope === "shop"
              ? "Signed in as staff. Every order is here."
              : scope === "own"
                ? "You're trying the shop's side with your own demo orders."
                : ""}
          </p>
        </div>
        <nav className="flex shrink-0 items-center gap-1">
          <Link
            href="/"
            className="flex h-11 items-center rounded-md px-3 font-semibold outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
          >
            Customer chat
          </Link>
          <button
            type="button"
            onClick={() => (scope === "shop" ? void signOut().then(start) : setSigningIn(true))}
            className="h-11 rounded-md px-3 font-semibold outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
          >
            {scope === "shop" ? "Sign out" : "Staff sign in"}
          </button>
        </nav>
      </header>

      {scope === "none" ? (
        <Welcome onSignIn={() => setSigningIn(true)} />
      ) : (
        <div className="min-h-0 flex-1 lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)_23rem]">
          <section
            aria-label="Orders"
            className={cn(
              "h-full min-h-0 flex-col border-r bg-card lg:flex",
              pane === "queue" ? "flex" : "hidden",
            )}
          >
            <div className="flex shrink-0 border-b px-2" role="group" aria-label="Show orders">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={tab === item.id}
                  onClick={() => void switchTab(item.id)}
                  className={cn(
                    "h-12 flex-1 border-b-[3px] border-transparent px-1 text-[0.9375rem] whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent",
                    tab === item.id && "border-primary font-semibold text-foreground",
                  )}
                >
                  {item.label}
                  {count(item.id) > 0 && (
                    <span className="ml-1 tabular-nums">{count(item.id)}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
              {queueError ? (
                <div className="space-y-3 p-5" role="alert">
                  <p>{queueError}</p>
                  <Button
                    variant="outline"
                    onClick={() => void (scope ? refreshQueue(tab) : start())}
                  >
                    Try again
                  </Button>
                </div>
              ) : !queue ? (
                <div className="space-y-4 p-4" role="status" aria-label="Loading orders">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-16 w-full" />
                  ))}
                </div>
              ) : queue.orders.length === 0 ? (
                <div className="space-y-3 p-5">
                  <p>{TABS.find((item) => item.id === tab)?.empty}</p>
                  {tab === "awaiting_approval" && (
                    <Link
                      href="/"
                      className="font-semibold text-primary underline underline-offset-4"
                    >
                      Send an order as a customer
                    </Link>
                  )}
                </div>
              ) : (
                <ul>
                  {queue.orders.map((order) => (
                    <li key={order.id} className="border-b">
                      <button
                        type="button"
                        aria-current={selected === order.id ? "true" : undefined}
                        onClick={() => {
                          setPane("order");
                          if (selected !== order.id) void open(order.id);
                        }}
                        className={cn(
                          "grid w-full grid-cols-[1fr_auto] gap-x-3 px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          selected === order.id && "bg-paper hover:bg-paper",
                        )}
                      >
                        <span className="truncate font-semibold">{order.customer_name}</span>
                        <span className="text-right text-sm text-muted-foreground tabular-nums">
                          {when(order.created_at)}
                        </span>
                        <span className="truncate text-[0.9375rem]">
                          {(order.items ?? []).join(", ")}
                        </span>
                        <span className="text-right font-semibold tabular-nums">
                          {rupees(order.total_paise)}
                        </span>
                        <span className="text-sm text-serial tabular-nums">
                          No. {order.order_no}
                        </span>
                        {order.needs_person && order.status === "awaiting_approval" && (
                          <span className="text-right text-sm font-semibold text-look">
                            Needs a look
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <main
            className={cn("h-full min-h-0 flex-col lg:flex", pane === "queue" ? "hidden" : "flex")}
          >
            <div className="flex h-12 shrink-0 items-center justify-between border-b bg-card px-2 xl:hidden">
              <Button
                variant="ghost"
                onClick={() => setPane("queue")}
                className="h-11 text-base lg:hidden"
              >
                <ArrowLeft aria-hidden="true" />
                Orders
              </Button>
              {opened && (
                <Button
                  variant="ghost"
                  onClick={() => setPane(pane === "chat" ? "order" : "chat")}
                  className="ml-auto h-11 text-base"
                >
                  {pane === "chat" ? "Back to the order" : "See their messages"}
                </Button>
              )}
            </div>
            {opened ? (
              <>
                <div
                  className={cn(
                    "min-h-0 flex-1 flex-col",
                    pane === "chat" ? "hidden xl:flex" : "flex",
                  )}
                >
                  <OrderSheet
                    key={opened.order.id}
                    order={opened.order}
                    parts={parts}
                    busy={busy}
                    error={error}
                    onSave={(lines: LineEdit[]) => void act((order) => saveLines(order, lines))}
                    onApprove={() => void act(approveOrder)}
                    onDecline={(reason) => void act((order) => declineOrder(order, reason))}
                    onNext={tab === "awaiting_approval" && nextId ? () => void open(nextId) : null}
                  />
                </div>
                {pane === "chat" && (
                  <div className="flex min-h-0 flex-1 xl:hidden">
                    <Conversation {...opened} />
                  </div>
                )}
              </>
            ) : error ? (
              <p role="alert" className="p-6 text-destructive">
                {error}
              </p>
            ) : selected || !queue ? (
              <div className="p-6" role="status" aria-label="Loading order">
                <Skeleton className="mx-auto h-96 max-w-3xl" />
              </div>
            ) : (
              <p className="m-auto max-w-[40ch] p-6 text-center text-muted-foreground">
                Orders show up here as customers send them.
              </p>
            )}
          </main>

          <aside
            aria-label="Customer's messages"
            className="hidden h-full min-h-0 border-l xl:flex"
          >
            {opened && <Conversation {...opened} />}
          </aside>
        </div>
      )}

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

function Conversation({ order, messages }: Opened) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.parentElement?.scrollTo({ top: end.current.offsetTop });
  }, [order.id, messages.length]);
  return (
    <section className="flex min-h-0 w-full flex-1 flex-col">
      <h2 className="flex h-12 shrink-0 items-center border-b bg-card px-4 font-semibold">
        Messages with {order.customer_name}
      </h2>
      <div className="thread scrollbar-thin relative min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
        {messages.map((message, index) => {
          const about = message.about_this_order;
          const changed = index > 0 && messages[index - 1].about_this_order !== about;
          return (
            <div key={message.seq}>
              {changed && (
                <p className="py-3 text-center">
                  <span className="rounded-md bg-card px-3 py-1 text-sm">
                    {about ? `Order ${order.order_no}` : "Not about this order"}
                  </span>
                </p>
              )}
              <ChatLine
                text={message.body}
                mine={message.direction === "out"}
                time={message.created_at}
                read
                important={message.kind === "confirmation"}
              />
            </div>
          );
        })}
        <div ref={end} />
      </div>
    </section>
  );
}

function Welcome({ onSignIn }: { onSignIn: () => void }) {
  return (
    <main className="thread flex flex-1 items-center justify-center p-5">
      <div className="sheet max-w-md px-7 pt-9 pb-7 text-ink">
        <h2 className="text-2xl leading-tight font-bold text-balance">
          Send an order first, then approve it here
        </h2>
        <p className="mt-2 text-lg leading-snug">
          Chat as a customer, then come back to see the same order from the shop's side.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild className="h-11 px-5 text-base font-semibold">
            <Link href="/">Open the customer chat</Link>
          </Button>
          <Button
            variant="ghost"
            onClick={onSignIn}
            className="h-11 px-4 text-base hover:bg-ink/8 hover:text-ink"
          >
            Staff sign in
          </Button>
        </div>
      </div>
    </main>
  );
}
