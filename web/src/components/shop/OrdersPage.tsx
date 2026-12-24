"use client";

import { useRows } from "@/lib/rows";
import { Glide } from "@/components/Glide";
import { cn } from "cn";
import { ArrowLeft, MessagesSquare, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { SearchBox } from "@/components/Catalogue";
import { ChatLoading, OrderLoading, QueueLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { NEWS, PayStatus } from "@/components/shop/Money";
import { NewOrder } from "@/components/shop/NewOrder";
import { blockerFor, OrderSheet } from "@/components/shop/OrderSheet";
import { SidePanel } from "@/components/shop/SidePanel";
import { Skeleton } from "@/components/ui/skeleton";
import { Status, StatusTab } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  approveOrder,
  askAgain,
  cancelOrder,
  declineOrder,
  loadOrder,
  loadQueue,
  rupees,
  saveExtras,
  saveLines,
  takeOver,
  when,
  type LineEdit,
  type Only,
  type OrderEvent,
  type OrderStatus,
  type Queue,
  type ShopMessage,
  type ShopOrder,
} from "@/lib/api";

const TABS: { id: OrderStatus; empty: string }[] = [
  { id: "awaiting_approval", empty: "You're all caught up." },
  { id: "collecting", empty: "Nobody is keeping you waiting." },
  { id: "confirmed", empty: "No confirmed orders yet." },
  { id: "rejected", empty: "No declined or cancelled orders." },
];

export type Opened = { order: ShopOrder; messages: ShopMessage[]; events: OrderEvent[] };

/** Orders that can't simply be approved, or now can. */
const STOCK = {
  short: "Not enough stock",
  asked: "Waiting for their answer",
  waiting: "Waiting for stock",
  back: "Stock is back",
};

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

const SIZE = 20;

const FILTERS: Partial<Record<OrderStatus, [Only, string][]>> = {
  awaiting_approval: [
    ["all", "All"],
    ["look", "Needs a look"],
    ["back", "Stock is back"],
  ],
  confirmed: [
    ["all", "All"],
    ["to_give", "To hand over"],
    ["on_way", "On the way"],
    ["unpaid", "Not paid"],
  ],
};

const NONE: Partial<Record<Only, string>> = {
  look: "Nothing needs a look.",
  back: "Nobody is waiting for parts that have come in.",
  to_give: "Nothing is waiting to be handed over.",
  on_way: "No parcel is on the way.",
  unpaid: "Everyone has paid.",
};

export function OrdersPage() {
  const { parts, can } = useApp();
  const [taking, setTaking] = useState(false);
  const [made, setMade] = useState("");
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Orders">
        {can("sell") && (
          <Button onClick={() => setTaking(true)}>
            <Plus aria-hidden="true" />
            New order
          </Button>
        )}
      </PageBar>
      <OrdersDesk key={made} />
      <NewOrder
        open={taking}
        onOpenChange={setTaking}
        parts={parts ?? []}
        onMade={(order) => {
          setTaking(false);
          // The list reads the address when it starts, so it opens on the new order.
          history.replaceState(null, "", `/shop?order=${order.id}`);
          setMade(order.id);
        }}
      />
    </div>
  );
}

function OrdersDesk() {
  const { parts, reloadParts, setWaiting, can } = useApp();
  const [tab, setTab] = useState<OrderStatus>("awaiting_approval");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState(false);
  // A quantity in a box that isn't saved yet. Nothing can be approved until it is.
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  // On phones the queue, the order and the chat are separate screens.
  const [pane, setPane] = useState<"queue" | "order" | "side">("queue");
  const wanted = useRef<string | null>(null);
  // Which confirmed orders are listed. The ref is for refreshes that are already waiting.
  const [shown, setShown] = useState<Only>("all");
  const only = useRef<Only>("all");
  const working = useRef(false);
  const asked = useRef(0);
  const newest = useRef<string | null>(null);
  // Replies already announced, so each one is mentioned once. Null until the first list, whose
  // news is older than this visit and is marked there.
  const told = useRef<Set<string> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  /**
   * Only a click may write the address. Writing it after a wait would cancel a link that
   * someone pressed in the meantime.
   */
  const open = useCallback(async (id: string | null, write = true) => {
    wanted.current = id;
    setSelected(id);
    setError(null);
    setDeclining(false);
    if (write) history.replaceState(null, "", id ? `/shop?order=${id}` : "/shop");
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
    async (status: OrderStatus, text: string, at: number) => {
      const turn = ++asked.current;
      try {
        const kept = FILTERS[status] ? only.current : "all";
        let found = await loadQueue(status, text, at, SIZE, kept);
        // Approving the last order on the last page leaves that page empty.
        if (!found.orders.length && at > 1) {
          at -= 1;
          found = await loadQueue(status, text, at, SIZE, kept);
        }
        if (turn !== asked.current) return null;
        setPage(at);
        setQueue(found);
        setQueueError(null);
        setWaiting(found.counts.awaiting_approval ?? 0);
        for (const reply of found.replied) {
          if (reply.id === wanted.current) {
            // Loading it also marks the reply as read.
            const latest = await loadOrder(reply.id).catch(() => null);
            if (latest && wanted.current === reply.id) setOpened(latest);
          } else if (told.current && !told.current.has(reply.id + reply.news)) {
            toast(NEWS[reply.news].told(reply.customer_name), {
              action: {
                label: "Open",
                onClick: () => {
                  setPane("order");
                  void open(reply.id);
                },
              },
            });
          }
        }
        told.current = new Set(found.replied.map((reply) => reply.id + reply.news));
        if (status === "awaiting_approval" && !text && at === 1) {
          const seen = newest.current;
          const fresh = seen ? found.orders.filter((order) => order.created_at > seen) : [];
          newest.current = found.orders[0]?.created_at ?? seen ?? new Date().toISOString();
          if (seen && newest.current < seen) newest.current = seen;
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
      const found = linked ? await open(linked, false) : undefined;
      const linkedTo = found?.order.status ?? "awaiting_approval";
      const status = linkedTo === "cancelled" ? "rejected" : linkedTo;
      setTab(status);
      if (found) setPane("order");
      const list = await refresh(status, "", 1);
      if (!found && list) void open(list.orders[0]?.id ?? null, false);
    })();
  }, [open, refresh]);

  // Search as they type, without a request for every letter.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => void refresh(tab, search, 1), 200);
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
      void refresh(tab, search, page);
    }, 10_000);
    window.addEventListener("pointermove", touch);
    window.addEventListener("keydown", touch);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointermove", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [tab, search, page, refresh]);

  const switchTab = async (id: OrderStatus, keep: Only = "all") => {
    only.current = keep;
    setShown(keep);
    setTab(id);
    history.replaceState(null, "", "/shop");
    setQueue((now) => now && { ...now, orders: [], total: -1 }); // -1 while it loads
    const found = await refresh(id, search, 1);
    if (found) void open(found.orders[0]?.id ?? null, false);
  };

  /** An order staff take over moves to another tab, so go there with it. */
  const follow = (order: ShopOrder) => {
    if (tab === "collecting" && order.status === "awaiting_approval") {
      setTab("awaiting_approval");
      void refresh("awaiting_approval", search, 1);
    } else void refresh(tab, search, page);
  };

  /** Run one change on the open order. If it went stale, load the latest and say why. */
  const act = async (change: (order: ShopOrder) => Promise<ShopOrder>) => {
    if (!opened || working.current) return;
    const { order } = opened;
    working.current = true;
    setBusy(true);
    setError(null);
    let now = order;
    const reload = async () => {
      const latest = await loadOrder(order.id).catch(() => null);
      if (latest && wanted.current === order.id) setOpened(latest);
    };
    try {
      const next = await change(order);
      now = next;
      setOpened((was) => (was?.order.id === next.id ? { ...was, order: next } : was));
      await reload();
      // An offer keeps parts back, so the free stock changes too.
      if (next.status !== order.status || next.held_until !== order.held_until) reloadParts();
    } catch (problem) {
      const code = problem instanceof ApiError ? problem.code : undefined;
      if (code === "price_changed") {
        const lines = order.lines.map((l) => ({ line_id: l.id, part_id: l.part_id, qty: l.qty }));
        await saveLines(order, lines).catch(() => null);
      }
      if (code) await reload();
      if (wanted.current === order.id) setError(says(problem));
      else toast.error(`Order ${order.order_no}: ${says(problem)}`);
    } finally {
      working.current = false;
      setBusy(false);
      follow(now);
    }
  };

  const turnTo = async (to: number) => {
    history.replaceState(null, "", "/shop");
    const found = await refresh(tab, search, to);
    if (found) void open(found.orders[0]?.id ?? null, false);
  };

  const orders = queue?.orders ?? [];
  const filters = FILTERS[tab];
  const at = orders.findIndex((order) => order.id === selected);
  const next = orders.find((order) => order.id !== selected);
  const approve = () => {
    if (typing || working.current) return;
    setApproving(true);
    void act(approveOrder).finally(() => setApproving(false));
  };
  const sent = async () => {
    if (!opened) return;
    const id = opened.order.id;
    setError(null);
    const latest = await loadOrder(id).catch(() => null);
    if (latest && wanted.current === id) setOpened(latest);
    if (latest) follow(latest.order);
  };

  // Shortcuts: arrows or J/K move, Cmd+Enter approves, D declines, / searches.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [role=dialog], [role=menu]")) return;
    const pending = opened?.order.status === "awaiting_approval" && !busy && can("sell");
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

  const rows = useRows();

  return (
    <div className="min-h-0 flex-1 lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] desk:grid-cols-[22rem_minmax(0,1fr)_21rem] 2xl:grid-cols-[24rem_minmax(0,1fr)_25rem]">
      <section
        aria-label="Orders"
        className={cn(
          "h-full min-h-0 animate-in flex-col duration-300 ease-out fade-in-0 slide-in-from-left-6 lg:flex lg:animate-none lg:border-r",
          pane === "queue" ? "flex" : "hidden",
        )}
      >
        <div className="flex h-14 shrink-0 items-center border-b px-3">
          <SearchBox
            className="w-full"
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
          className="relative grid shrink-0 grid-cols-4 gap-1 border-b px-2"
          role="group"
          aria-label="Show orders"
        >
          <Glide className="z-10 border-b-2 border-foreground" />
          {TABS.map((item) => (
            <StatusTab
              key={item.id}
              status={item.id}
              count={queue ? (queue.counts[item.id] ?? 0) : undefined}
              work={item.id === "awaiting_approval" || item.id === "collecting"}
              on={tab === item.id}
              onClick={() => void switchTab(item.id)}
            />
          ))}
        </div>
        {filters && queue && (
          <div role="group" aria-label="Show only" className="flex flex-wrap gap-1.5 px-3 pt-2.5">
            {filters.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={shown === id}
                onClick={() => void switchTab(tab, id)}
                className={cn(
                  "h-8 rounded-full px-3 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  shown === id && "bg-accent text-foreground shadow-[inset_0_0_0_1px_var(--edge)]",
                )}
              >
                {label}
                {id !== "all" && <span className="ml-1.5 tabular-nums">{queue.left[id]}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="scrollbar-thin scroll-fade-b min-h-0 flex-1 overflow-y-auto">
          {queueError ? (
            <div className="space-y-3 p-4" role="alert">
              <p>{queueError}</p>
              <Button variant="outline" onClick={() => void refresh(tab, search, page)}>
                Try again
              </Button>
            </div>
          ) : !queue ? (
            <QueueLoading label="Loading orders" />
          ) : queue.total < 0 ? (
            // Usually too quick to need this, so it waits before it shows.
            <div className="animate-in delay-200 duration-200 fill-mode-both fade-in-0">
              <QueueLoading label="Loading orders" />
            </div>
          ) : orders.length === 0 ? (
            <div className="space-y-3 p-4">
              <p className="font-medium">
                {search
                  ? `Nothing matches "${search}".`
                  : (NONE[shown] ?? TABS.find((item) => item.id === tab)?.empty)}
              </p>
              {search && (
                <Button variant="outline" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              )}
            </div>
          ) : (
            <ul
              key={`${tab} ${shown} ${page}`}
              ref={rows}
              className="animate-in space-y-0.5 p-2 pb-5 duration-200 fade-in-0"
            >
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
                    <span className="truncate font-medium">
                      {order.customer_name}
                      <span className="ml-1.5 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">
                        {order.order_no}
                      </span>
                    </span>
                    <span className="text-right text-[0.8125rem] text-muted-foreground tabular-nums">
                      {when(order.created_at)}
                    </span>
                    <span className="truncate text-[0.8125rem] text-muted-foreground">
                      {(order.items ?? []).join(", ")}
                    </span>
                    <span className="text-right font-medium tabular-nums">
                      {rupees(order.total_paise)}
                    </span>
                    {order.news || order.reply_waiting ? (
                      <span className="pt-0.5 text-[0.8125rem] font-semibold text-brand">
                        {NEWS[order.news ?? "replied"].label}
                      </span>
                    ) : order.stock ? (
                      <span
                        className={cn(
                          "pt-0.5 text-[0.8125rem] font-medium",
                          order.stock === "back" ? "text-brand" : "text-look",
                        )}
                      >
                        {STOCK[order.stock]}
                      </span>
                    ) : tab === "confirmed" ? (
                      order.payable && (
                        <span className="col-span-2 flex flex-wrap gap-x-3 pt-0.5 text-[0.8125rem] text-muted-foreground">
                          <PayStatus
                            state={!order.unpaid ? "paid" : order.part_paid ? "part" : "unpaid"}
                            plain
                          />
                          {order.delivered
                            ? "Delivered"
                            : order.on_way
                              ? "On the way"
                              : order.handed_over
                                ? "Handed over"
                                : order.delivery
                                  ? "To send"
                                  : order.ready
                                    ? "Ready to collect"
                                    : "To pack"}
                        </span>
                      )
                    ) : (
                      // Declined and cancelled orders share a tab, so those say which they are.
                      (order.status === "awaiting_approval"
                        ? order.needs_person
                        : tab === "rejected") && (
                        <span className="pt-0.5">
                          <Status status={order.status} look plain />
                        </span>
                      )
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {queue && queue.total > 0 && (
          <Pager
            compact
            what="orders"
            page={page}
            size={SIZE}
            total={queue.total}
            onPage={(to) => void turnTo(to)}
          />
        )}
      </section>

      <main
        className={cn(
          "h-full min-h-0 animate-in flex-col duration-300 ease-out fade-in-0 slide-in-from-right-6 lg:flex lg:animate-none",
          pane === "queue" ? "hidden" : "flex",
        )}
      >
        <div className="h-14 shrink-0 border-b">
          <div className="mx-auto flex h-full max-w-3xl items-center gap-3 px-4 sm:px-6">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Back to the list"
              onClick={() => setPane("queue")}
              className={cn("-mr-1 -ml-2.5 lg:hidden", pane === "side" && "hidden")}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
            {opened ? (
              <>
                <h2 className="truncate text-base font-semibold tabular-nums">
                  Order {opened.order.order_no}
                </h2>
                <span key={opened.order.status} className="animate-count">
                  <Status status={opened.order.status} look={opened.order.needs_person} />
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={pane === "side" ? undefined : "Messages and history"}
                  onClick={() => setPane(pane === "side" ? "order" : "side")}
                  className="ml-auto desk:hidden"
                >
                  {pane === "side" ? (
                    "Back to the order"
                  ) : (
                    <>
                      <MessagesSquare aria-hidden="true" />
                      <span className="max-[24rem]:hidden">Messages</span>
                    </>
                  )}
                </Button>
              </>
            ) : (
              !error && (selected || !queue) && <Skeleton className="h-5 w-32" />
            )}
          </div>
        </div>
        {opened ? (
          <>
            <div
              className={cn(
                "min-h-0 flex-1 flex-col",
                pane === "side" ? "hidden desk:flex" : "flex",
              )}
            >
              <OrderSheet
                key={opened.order.id}
                order={opened.order}
                undelivered={
                  opened.messages.findLast((m) => m.about_this_order && m.direction === "out")
                    ?.problem ?? null
                }
                parts={parts ?? []}
                busy={busy}
                approving={approving}
                error={error}
                declining={declining}
                setDeclining={setDeclining}
                onSave={(lines: LineEdit[]) => void act((order) => saveLines(order, lines))}
                onExtras={(discount, delivery) =>
                  void act((order) => saveExtras(order, discount, delivery))
                }
                typing={typing}
                setTyping={setTyping}
                onApprove={approve}
                onDecline={(reason) => void act((order) => declineOrder(order, reason))}
                onCancel={(reason) => void act((order) => cancelOrder(order, reason))}
                onAskAgain={() =>
                  void act(async (order) => {
                    const next = await askAgain(order);
                    toast("Asked again");
                    return next;
                  })
                }
                onTakeOver={() => void act(takeOver)}
                onMoney={(change) => void act(change)}

                onNext={tab === "awaiting_approval" && next ? () => void open(next.id) : null}
              />
            </div>
            {pane === "side" && (
              <div className="flex min-h-0 flex-1 animate-in duration-250 ease-out fade-in-0 slide-in-from-right-6 desk:hidden">
                <SidePanel {...opened} onSent={sent} />
              </div>
            )}
          </>
        ) : error ? (
          <p role="alert" className="p-6 text-destructive">
            {error}
          </p>
        ) : selected || !queue ? (
          <OrderLoading />
        ) : (
          <p className="m-auto max-w-[40ch] p-6 text-center text-muted-foreground">
            Orders open here as customers send them.
          </p>
        )}
      </main>

      <aside aria-label="Messages and history" className="hidden h-full min-h-0 border-l desk:flex">
        {opened ? (
          <SidePanel {...opened} onSent={sent} />
        ) : (
          !error && (selected || !queue) && <ChatLoading className="w-full px-3 pt-18" />
        )}
      </aside>
    </div>
  );
}
