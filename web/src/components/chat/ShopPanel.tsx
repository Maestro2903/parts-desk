import { cn } from "cn";
import { RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Catalogue } from "@/components/Catalogue";
import { BillLink } from "@/components/Bill";
import { Status } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import { rupees, when, type Slip } from "@/lib/api";

export type Tab = "parts" | "orders";

/** What a customer can look up beside the chat: the parts list and their own orders. */
export function ShopPanel(props: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  orders: Slip[];
  onPart: (name: string) => void;
  onRepeat: (order: Slip) => void;
  onCancel: (order: Slip) => Promise<void>;
  me: { name: string; phone: string } | null;
  onSignOut: () => Promise<void>;
}) {
  const { tab, orders } = props;
  const base = useId(); // The phone sheet and the side panel can both be on the page.
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 p-4 pb-3">
        <div role="tablist" aria-label="Look up" className="flex rounded-lg bg-muted p-1">
          {(
            [
              ["parts", "Parts"],
              ["orders", orders.length ? `Your orders (${orders.length})` : "Your orders"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`${base}-${id}`}
              aria-selected={tab === id}
              aria-controls={base}
              onClick={() => props.onTab(id)}
              className={cn(
                "h-8 flex-1 rounded-md font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                tab === id && "bg-card text-foreground shadow-control",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id={base} aria-labelledby={`${base}-${tab}`} className="min-h-0 flex-1">
        {tab === "parts" ? <Catalogue onPick={props.onPart} /> : <Orders {...props} />}
      </div>
    </div>
  );
}

function Orders(props: {
  orders: Slip[];
  onRepeat: (order: Slip) => void;
  onCancel: (order: Slip) => Promise<void>;
  me: { name: string; phone: string } | null;
  onSignOut: () => Promise<void>;
}) {
  if (!props.me) {
    return (
      <p className="px-4 py-2 text-muted-foreground">
        Sign in below the chat to see your orders and their prices.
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
          const total = order.lines.reduce((sum, line) => sum + (line.line_total_paise ?? 0), 0);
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
              {["collecting", "awaiting_approval", "confirmed"].includes(order.status) && (
                <Cancel order={order} onCancel={props.onCancel} />
              )}
            </li>
          );
        })}
      </ul>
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
        {props.order.pay_state === "paid" || props.order.bill_no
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
          {props.order.pay_state === "paid" || props.order.bill_no ? "Ask them" : "Yes, cancel it"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
