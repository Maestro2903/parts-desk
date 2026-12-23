"use client";

import { cn } from "cn";
import { ArrowLeft, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SearchBox } from "@/components/Catalogue";
import { blockerFor, OrderSheet } from "@/components/shop/OrderSheet";
import { useShop } from "@/components/shop/ShopShell";
import { SidePanel } from "@/components/shop/SidePanel";
import { Status } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ApiError,
  approveOrder,
  declineOrder,
  loadOrder,
  loadQueue,
  rupees,
  saveLines,
  when,
  type LineEdit,
  type OrderEvent,
  type OrderStatus,
  type Queue,
  type ShopMessage,
  type ShopOrder,
} from "@/lib/api";

const TABS: { id: OrderStatus; label: string; empty: string }[] = [
  { id: "awaiting_approval", label: "To approve", empty: "You're all caught up." },
  { id: "confirmed", label: "Confirmed", empty: "No confirmed orders yet." },
  { id: "rejected", label: "Declined", empty: "No declined orders." },
];

export type Opened = { order: ShopOrder; messages: ShopMessage[]; events: OrderEvent[] };

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

export function OrdersPage() {
  const { parts, reloadParts, setWaiting } = useShop();
  const [tab, setTab] = useState<OrderStatus>("awaiting_approval");
  const [search, setSearch] = useState("");
  const [queue, setQueue] = useState<Queue | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  // On phones the queue, the order and the chat are separate screens.
  const [pane, setPane] = useState<"queue" | "order" | "side">("queue");
  const wanted = useRef<string | null>(null);
  const working = useRef(false);
  const asked = useRef(0);
  const known = useRef<Set<string> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const open = useCallback(async (id: string | null) => {
    wanted.current = id;
    setSelected(id);
    setError(null);
    setDeclining(false);
    history.replaceState(null, "", id ? `/shop?order=${id}` : "/shop");
    if (!id) return setOpened(null);
    try {
      const found = await loadOrder(id);
      // Ignore a slow answer for an order that is no longer selected.
      if (wanted.current === id) setOpened(found);
      return found;
    } catch (problem) {
      if (wanted.current === id) {
        setOpened(null);
        setError(says(problem));
      }
    }
  }, []);

  const refresh = useCallback(
    async (status: OrderStatus, text: string) => {
      const turn = ++asked.current;
      try {
        const found = await loadQueue(status, text);
        if (turn !== asked.current) return null;
        setQueue(found);
        setQueueError(null);
        setWaiting(found.counts.awaiting_approval ?? 0);
        if (status === "awaiting_approval" && !text) {
          const before = known.current;
          const fresh = before ? found.orders.filter((order) => !before.has(order.id)) : [];
          known.current = new Set([...(before ?? []), ...found.orders.map((order) => order.id)]);
          if (fresh[0]) {
            toast(`New order from ${fresh[0].customer_name}`, {
              description: rupees(fresh[0].total_paise),
              action: {
                label: "Open",
                onClick: () => {
                  setPane("order");
                  void open(fresh[0].id);
                },
              },
            });
          }
        }
        return found;
      } catch (problem) {
        if (turn === asked.current) setQueueError(says(problem));
        return null;
      }
    },
    [open, setWaiting],
  );

  // First load: open the order in the address, or the newest one.
  useEffect(() => {
    void (async () => {
      const linked = new URLSearchParams(location.search).get("order");
      const found = linked ? await open(linked) : undefined;
      const status = found?.order.status ?? "awaiting_approval";
      setTab(status);
      if (found) setPane("order");
      const list = await refresh(status, "");
      if (!found && list) void open(list.orders[0]?.id ?? null);
    })();
  }, [open, refresh]);

  // Search as they type, without a request for every letter.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => void refresh(tab, search), 200);
    return () => clearTimeout(timer);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  // Look for new orders while someone is using the page, then let the database rest.
  useEffect(() => {
    let active = Date.now();
    const touch = () => {
      active = Date.now();
    };
    const timer = setInterval(() => {
      if (document.hidden || working.current || Date.now() - active > 10 * 60_000) return;
      void refresh(tab, search);
    }, 10_000);
    window.addEventListener("pointermove", touch);
    window.addEventListener("keydown", touch);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointermove", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [tab, search, refresh]);

  const switchTab = async (id: OrderStatus) => {
    setTab(id);
    setQueue((now) => now && { ...now, orders: [] });
    const found = await refresh(id, search);
    if (found) void open(found.orders[0]?.id ?? null);
  };

  /** Run one change on the open order. If it went stale, load the latest and say why. */
  const act = async (change: (order: ShopOrder) => Promise<ShopOrder>) => {
    if (!opened || working.current) return;
    const { order } = opened;
    working.current = true;
    setBusy(true);
    setError(null);
    const reload = async () => {
      const latest = await loadOrder(order.id).catch(() => null);
      if (latest && wanted.current === order.id) setOpened(latest);
    };
    try {
      const next = await change(order);
      setOpened((now) => (now?.order.id === next.id ? { ...now, order: next } : now));
      await reload();
      if (next.status !== order.status) reloadParts();
    } catch (problem) {
      const code = problem instanceof ApiError ? problem.code : undefined;
      if (code === "price_changed") {
        const lines = order.lines.map((l) => ({ line_id: l.id, part_id: l.part_id, qty: l.qty }));
        await saveLines(order, lines).catch(() => null);
      }
      if (code) await reload();
      setError(says(problem));
    } finally {
      working.current = false;
      setBusy(false);
      void refresh(tab, search);
    }
  };

  const orders = queue?.orders ?? [];
  const at = orders.findIndex((order) => order.id === selected);
  const next = orders.find((order) => order.id !== selected);
  const approve = () => void act(approveOrder);

  // Shortcuts: arrows or J/K move, Cmd+Enter approves, D declines, / searches.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [role=dialog], [role=menu]")) return;
    const pending = opened?.order.status === "awaiting_approval" && !busy;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      if (pending && !blockerFor(opened.order)) approve();
    } else if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    } else if (event.key === "j" || event.key === "ArrowDown") {
      const to = orders[Math.min(at + 1, orders.length - 1)];
      if (to && to.id !== selected) void open(to.id);
    } else if (event.key === "k" || event.key === "ArrowUp") {
      const to = orders[Math.max(at - 1, 0)];
      if (to && to.id !== selected) void open(to.id);
    } else if (event.key === "d" && pending) {
      setDeclining(true);
    } else if (event.key === "/") {
      searchInput.current?.focus();
    } else return;
    event.preventDefault();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  useEffect(() => {
    document.querySelector(`[data-order="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div className="h-full lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)_21rem]">
      <section
        aria-label="Orders"
        className={cn(
          "h-full min-h-0 flex-col lg:flex lg:border-r",
          pane === "queue" ? "flex" : "hidden",
        )}
      >
        <div className="shrink-0 px-3 pt-3">
          <h1 className="sr-only">Orders</h1>
          <SearchBox
            inputRef={searchInput}
            value={search}
            onChange={(text) => {
              typed.current = true;
              setSearch(text);
            }}
            label="Search orders"
          />
        </div>
        <div
          className="mt-2 flex shrink-0 gap-3.5 border-b px-4 lg:gap-3 lg:px-3.5"
          role="group"
          aria-label="Show orders"
        >
          {TABS.map((item) => {
            const count = queue?.counts[item.id] ?? 0;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                onClick={() => void switchTab(item.id)}
                className={cn(
                  "-mb-px h-10 border-b-2 border-transparent text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline",
                  tab === item.id && "border-foreground text-foreground",
                )}
              >
                {item.label}
                {count > 0 && (
                  <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          {queueError ? (
            <div className="space-y-3 p-4" role="alert">
              <p>{queueError}</p>
              <Button variant="outline" onClick={() => void refresh(tab, search)}>
                Try again
              </Button>
            </div>
          ) : !queue ? (
            <div className="space-y-2 p-3" role="status" aria-label="Loading orders">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-18" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div className="space-y-3 p-4">
              <p className="font-medium">
                {search
                  ? `Nothing matches "${search}".`
                  : TABS.find((item) => item.id === tab)?.empty}
              </p>
              {search ? (
                <Button variant="outline" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              ) : (
                tab === "awaiting_approval" && (
                  <Button asChild variant="outline">
                    <Link href="/chat">Send an order as a customer</Link>
                  </Button>
                )
              )}
            </div>
          ) : (
            <ul className="space-y-0.5 p-2">
              {orders.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    data-order={order.id}
                    aria-current={selected === order.id ? "true" : undefined}
                    onClick={() => {
                      setPane("order");
                      if (selected !== order.id) void open(order.id);
                    }}
                    className={cn(
                      "grid w-full scroll-my-2 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-lg px-3 py-2.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                      selected === order.id && "bg-accent shadow-[inset_0_0_0_1px_var(--edge)]",
                    )}
                  >
                    <span className="truncate font-medium">{order.customer_name}</span>
                    <span className="text-right text-[0.8125rem] text-muted-foreground tabular-nums">
                      {when(order.created_at)}
                    </span>
                    <span className="truncate text-[0.8125rem] text-muted-foreground">
                      {(order.items ?? []).join(", ")}
                    </span>
                    <span className="text-right font-medium tabular-nums">
                      {rupees(order.total_paise)}
                    </span>
                    {order.needs_person && order.status === "awaiting_approval" && (
                      <span className="pt-0.5">
                        <Status status={order.status} look plain />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="hidden shrink-0 items-center gap-1.5 border-t px-4 py-2.5 text-xs text-muted-foreground lg:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
          <Kbd className="ml-2">⌘↵</Kbd> approve
          <Kbd className="ml-2">D</Kbd> decline
        </p>
      </section>

      <main className={cn("h-full min-h-0 flex-col lg:flex", pane === "queue" ? "hidden" : "flex")}>
        <div className="flex h-11 shrink-0 items-center justify-between border-b px-2 xl:hidden">
          <Button variant="ghost" size="sm" onClick={() => setPane("queue")} className="lg:hidden">
            <ArrowLeft aria-hidden="true" />
            Orders
          </Button>
          {opened && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPane(pane === "side" ? "order" : "side")}
              className="ml-auto"
            >
              {pane !== "side" && <MessagesSquare aria-hidden="true" />}
              {pane === "side" ? "Back to the order" : "Messages and history"}
            </Button>
          )}
        </div>
        {opened ? (
          <>
            <div
              className={cn("min-h-0 flex-1 flex-col", pane === "side" ? "hidden xl:flex" : "flex")}
            >
              <OrderSheet
                key={opened.order.id}
                order={opened.order}
                parts={parts ?? []}
                busy={busy}
                error={error}
                declining={declining}
                setDeclining={setDeclining}
                onSave={(lines: LineEdit[]) => void act((order) => saveLines(order, lines))}
                onApprove={approve}
                onDecline={(reason) => void act((order) => declineOrder(order, reason))}
                onNext={tab === "awaiting_approval" && next ? () => void open(next.id) : null}
              />
            </div>
            {pane === "side" && (
              <div className="flex min-h-0 flex-1 xl:hidden">
                <SidePanel {...opened} />
              </div>
            )}
          </>
        ) : error ? (
          <p role="alert" className="p-6 text-destructive">
            {error}
          </p>
        ) : selected || !queue ? (
          <div
            className="mx-auto w-full max-w-2xl space-y-5 p-7"
            role="status"
            aria-label="Loading order"
          >
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-72" />
          </div>
        ) : (
          <p className="m-auto max-w-[40ch] p-6 text-center text-muted-foreground">
            Orders open here as customers send them.
          </p>
        )}
      </main>

      <aside aria-label="Messages and history" className="hidden h-full min-h-0 border-l xl:flex">
        {opened && <SidePanel {...opened} />}
      </aside>
    </div>
  );
}
