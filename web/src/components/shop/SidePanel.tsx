import { Glide } from "@/components/Glide";
import { cn } from "cn";
import { Fragment, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppShell";
import { ChatLine } from "@/components/ChatLine";
import type { Opened } from "@/components/shop/OrdersPage";
import { Reply } from "@/components/shop/Reply";
import { MediaView } from "@/components/MediaView";
import { loadCustomerMedia, rupees, when, type OrderEvent } from "@/lib/api";

export function SidePanel(props: Opened & { onSent: () => Promise<void> }) {
  const { can } = useApp();
  const [view, setView] = useState<"messages" | "history">("messages");
  return (
    <section className="flex min-h-0 w-full flex-1 flex-col">
      <div
        className="relative flex h-14 shrink-0 items-center gap-1 border-b px-3"
        role="group"
        aria-label="Show"
      >
        <Glide className="rounded-md bg-accent" />
        {(["messages", "history"] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={cn(
              "relative h-8 rounded-md px-3 text-[0.8125rem] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              view === id && "text-foreground",
            )}
          >
            {id === "messages" ? "Messages" : "History"}
          </button>
        ))}
      </div>
      {view === "messages" ? (
        // One key for both. The same key on each would leave the last customer's messages behind.
        <Fragment key={props.order.id}>
          <Messages {...props} />
          {can("sell") && <Reply order={props.order} onSent={props.onSent} />}
        </Fragment>
      ) : (
        <History events={props.events} />
      )}
    </section>
  );
}

function Messages({ order, messages }: Opened) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef("");
  // Not how many there are: a long chat always holds its latest 60.
  const newest = messages.at(-1)?.seq;
  // What was there when this order opened stays still. Only later messages move in.
  const [old] = useState(() => new Set(messages.map((message) => message.seq)));
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.scrollTo({
      top: box.current.scrollHeight,
      behavior: shown.current === order.id && !calm ? "smooth" : "instant",
    });
    shown.current = order.id;
  }, [order.id, newest]);
  // While the panel is hidden on a small window it can't scroll, so do it when it appears.
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    let hidden = !node.clientHeight;
    const size = new ResizeObserver(() => {
      if (hidden && node.clientHeight) node.scrollTo({ top: node.scrollHeight });
      hidden = !node.clientHeight;
    });
    size.observe(node);
    return () => size.disconnect();
  }, []);
  return (
    <div className="thread flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        className="scrollbar-thin min-h-0 flex-1 animate-in space-y-0.5 overflow-y-auto px-3 py-4 duration-200 fade-in-0"
      >
        {messages.map((message, index) => {
          const about = message.about_this_order;
          const before = messages[index - 1];
          const changed = before !== undefined && before.about_this_order !== about;
          const first = changed || before?.direction !== message.direction;
          return (
            <div key={message.seq} className={cn(first && index > 0 && "pt-3")}>
              {changed && (
                <p className="flex items-center gap-3 pt-1 pb-4 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                  {about ? `Order ${order.order_no}` : "Another order"}
                </p>
              )}
              <ChatLine
                compact
                fresh={!old.has(message.seq)}
                linkMine
                text={message.body}
                media={
                  message.media && (
                    <MediaView
                      kind={message.kind === "image" ? "image" : "voice"}
                      load={() => loadCustomerMedia(message.seq)}
                    />
                  )
                }
                mine={message.direction === "out"}
                by={message.staff ?? undefined}
                first={first}
                time={message.created_at}
                read={message.status !== "failed"}
                problem={message.problem}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

const WHAT: Record<OrderEvent["action"], (event: OrderEvent) => string> = {
  submitted: () => "Drafted from the chat",
  flagged: (event) => event.after?.reason ?? "Marked for a look",
  edited: (event) => `Changed the order, now ${rupees(event.after?.total_paise ?? 0)}`,
  taken: () => "Took the order in person",
  offered: (event) => `Offered what is in stock, ${rupees(event.after?.total_paise ?? 0)}`,
  offer_yes: (event) => `Agreed to what is in stock, ${rupees(event.after?.total_paise ?? 0)}`,
  offer_wait: () => "Chose to wait for the stock",
  offer_stopped: () => "Stopped waiting for an answer about the stock",
  cancel_asked: () => "Asked to cancel",
  kept: () => "Kept the order",
  says_paid: () => "Said they paid by UPI",
  paid: (event) => `Paid ${rupees(event.after?.total_paise ?? 0)} ${event.after?.reason ?? ""}`,
  ready: () => "Told the customer the parts are ready",
  handed_over: () => "Handed over the parts",
  address: () => "Saved the delivery address",
  sent: (event) =>
    `Sent with ${event.after?.carrier ?? "a carrier"}${event.after?.tracking_no ? `, ${event.after.tracking_no}` : ""}`,
  delivered: () => "Marked it as delivered",
  came_back: () => "The parcel came back",
  refund_sent: (event) => `Sent back ${rupees(event.after?.total_paise ?? 0)}`,
  refunded: (event) =>
    event.after?.reason
      ? `Returned ${rupees(event.after.total_paise ?? 0)} ${event.after.reason}`
      : "The refund arrived",
  taken_over: () => "Stopped waiting for the customer's answer",
  approved: () => "Approved",
  cancelled: (event) => `Cancelled, parts back in stock: ${event.after?.reason ?? "no reason"}`,
  rejected: (event) => `Declined: ${event.after?.reason ?? "no reason"}`,
};

function History({ events }: { events: OrderEvent[] }) {
  return (
    <ol className="scrollbar-thin min-h-0 flex-1 animate-in overflow-y-auto p-5 duration-200 fade-in-0">
      {events.map((event, index) => (
        <li key={event.id} className="relative flex gap-3.5 pb-6 last:pb-0">
          {index < events.length - 1 && (
            <span
              className="absolute top-4 bottom-[-0.25rem] left-[0.21875rem] w-px bg-border"
              aria-hidden="true"
            />
          )}
          <span
            className={cn(
              "relative mt-1.5 size-2 shrink-0 rounded-full bg-input",
              ["approved", "paid"].includes(event.action) && "bg-[#17966c]",
              event.action === "rejected" && "bg-[#d5453b]",
              ["flagged", "cancel_asked", "says_paid"].includes(event.action) && "bg-[#e29a1f]",
            )}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="leading-snug font-medium wrap-anywhere">
              {(WHAT[event.action] ?? (() => event.action))(event)}
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              {event.actor}, {when(event.created_at)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
