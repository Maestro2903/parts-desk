import { cn } from "cn";
import { RotateCcw, X } from "lucide-react";
import { useId, useState } from "react";
import { Catalogue } from "@/components/Catalogue";
import { BillLink, slipTotal } from "@/components/Bill";
import { Status } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import { rupees, when, type Slip } from "@/lib/api";

export type Tab = "parts" | "orders";

/** What a customer can look up beside the chat: the parts list and their own orders. */
export function ShopPanel(props: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  orders: Slip[];
  /** All they ever made. Only the newest and the open ones are listed. */
  count: number;
  picked: Map<string, number>;
  onPart: (name: string, by: 1 | -1) => void;
  /** Over the chat, a way back to the message they are building. */
  onWrite?: () => void;
  onClose?: () => void;
  onRepeat: (order: Slip) => void;
  onCancel: (order: Slip) => Promise<void>;
  me: { name: string; phone: string } | null;
  onSignOut: () => Promise<void>;
}) {
  const { tab, count, picked, onWrite } = props;
  const chosen = [...picked.values()].reduce((sum, qty) => sum + qty, 0);
  const base = useId(); // The phone sheet and the side panel can both be on the page.
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2 px-4 short:h-13">
        <div
          role="tablist"
          aria-label="Look up"
          className="relative flex w-full rounded-lg bg-muted p-1"
        >
          <span
            aria-hidden="true"
            className={cn(
              "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-md bg-card shadow-control transition-transform duration-300 ease-out",
              tab === "orders" && "translate-x-full",
            )}
          />
          {(
            [
              ["parts", "Parts"],
              ["orders", count ? `Your orders (${count})` : "Your orders"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`${base}-${id}`}
              aria-selected={tab === id}
              aria-controls={base}
              tabIndex={tab === id ? 0 : -1}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                const next = id === "parts" ? "orders" : "parts";
                props.onTab(next);
                document.getElementById(`${base}-${next}`)?.focus();
              }}
              onClick={() => props.onTab(id)}
              className={cn(
                "relative h-8 flex-1 rounded-md pointer-coarse:h-9 font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                tab === id && "text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {props.onClose && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Close"
            className="-mr-2 pointer-coarse:size-11"
            onClick={props.onClose}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <div
        key={tab}
        role="tabpanel"
        id={base}
        aria-labelledby={`${base}-${tab}`}
        className="min-h-0 flex-1 animate-in duration-300 fade-in-0"
      >
        {tab === "parts" ? (
          <Catalogue picked={picked} onPick={props.onPart} />
        ) : (
          <Orders {...props} />
        )}
      </div>
      {onWrite && chosen > 0 && (
        <div className="shrink-0 animate-rise border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] short:py-2">
          <Button className="h-11 w-full tabular-nums" onClick={onWrite}>
            Continue with {chosen} {chosen === 1 ? "part" : "parts"}
          </Button>
        </div>
      )}
    </div>
  );
}

function Orders(props: {
  orders: Slip[];
  /** All they ever made. Only the newest and the open ones are listed. */
  count: number;
  onRepeat: (order: Slip) => void;
  onCancel: (order: Slip) => Promise<void>;
  me: { name: string; phone: string } | null;
  onSignOut: () => Promise<void>;
}) {
  if (!props.me) {
    return (
      <p className="px-4 py-2 text-muted-foreground">
        Sign in to see your orders and their prices.
      </p>
    );
  }
  return (
    <div className="scrollbar-thin h-full overflow-y-auto px-4 pb-4">
      <Account {...props.me} onSignOut={props.onSignOut} />
      {props.orders.length === 0 && (
        <p className="border-t pt-4 text-muted-foreground">
          You haven't ordered anything yet. Your orders and their prices will be listed here.
        </p>
      )}
      <ul className="divide-y border-y empty:hidden">
        {props.orders.map((order) => {
          const total = slipTotal(order);
          return (
            <li key={order.order_no} className="py-3.5">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold tabular-nums">Order {order.order_no}</p>
                {order.status === "collecting" ? (
                  <p className="text-[0.8125rem] text-muted-foreground">Waiting for your answer</p>
                ) : order.status === "awaiting_approval" ? (
                  <p className="text-[0.8125rem] text-muted-foreground">With the shop</p>
                ) : (
                  <Status status={order.status} plain />
                )}
              </div>
              <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate" title={line.name}>
                      {line.name}
                    </span>
                    {line.qty && <span className="shrink-0 tabular-nums">x {line.qty}</span>}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex min-h-8 items-center justify-between gap-3">
                <p className="tabular-nums">
                  <span className="font-medium">{total ? rupees(total) : ""}</span>{" "}
                  <span className="text-[0.8125rem] text-muted-foreground">
                    {when(order.created_at)}
                  </span>
                </p>
                {order.status !== "collecting" && (
                  <Button variant="outline" size="sm" onClick={() => props.onRepeat(order)}>
                    <RotateCcw aria-hidden="true" />
                    Order again
                  </Button>
                )}
              </div>
              <BillLink slip={order} />
              {order.cancel_asked ? (
                <p className="mt-2 text-[0.8125rem] text-muted-foreground">
                  You asked the shop to cancel this.
                </p>
              ) : (
                ["collecting", "awaiting_approval", "confirmed"].includes(order.status) && (
                  <Cancel order={order} onCancel={props.onCancel} />
                )
              )}
            </li>
          );
        })}
      </ul>
      {props.count > props.orders.length && (
        <p className="pt-3 text-[0.8125rem] text-muted-foreground">
          These are your newest orders. Ask the shop about older ones.
        </p>
      )}
    </div>
  );
}

function Account(props: { name: string; phone: string; onSignOut: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="pb-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{props.name}</p>
          <p className="text-[0.8125rem] text-muted-foreground tabular-nums">{props.phone}</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await props.onSignOut();
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : "Not signed out. Try again.");
              setBusy(false);
            }
          }}
        >
          Sign out
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-[0.8125rem] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** After they have paid or have the parts, this asks the shop instead. */
function Cancel(props: { order: Slip; onCancel: (order: Slip) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const { order } = props;
  const ask =
    order.says_paid || order.handed_over || order.paid_paise > 0 || order.bill_no !== null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!asking) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="mt-1 -ml-2.5 text-muted-foreground"
        onClick={() => setAsking(true)}
      >
        Cancel order
      </Button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <p>
        {ask
          ? `Ask the shop to cancel order ${props.order.order_no}?`
          : `Cancel order ${props.order.order_no}?`}
      </p>
      {error && (
        <p role="alert" className="text-[0.8125rem] text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="destructive"
          autoFocus
          disabled={busy}
          onClick={() => {
            setBusy(true);
            props
              .onCancel(props.order)
              .then(() => setAsking(false))
              .catch((problem) =>
                setError(problem instanceof Error ? problem.message : "Not cancelled. Try again."),
              )
              .finally(() => setBusy(false));
          }}
        >
          {ask ? "Ask them" : "Yes, cancel it"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
