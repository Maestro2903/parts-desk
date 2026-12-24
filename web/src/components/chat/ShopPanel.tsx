import { cn } from "cn";
import { RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { PhoneNumber } from "@/components/chat/PhoneNumber";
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
  phone: string | null;
  onPhone: (phone: string) => Promise<void>;
  onStartAgain: () => void;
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
  phone: string | null;
  onPhone: (phone: string) => Promise<void>;
  onStartAgain: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (props.orders.length === 0) {
    return (
      <p className="px-4 py-2 text-muted-foreground">
        You haven't ordered anything yet. Your orders and their prices will be listed here.
      </p>
    );
  }
  return (
    <div className="scrollbar-thin h-full overflow-y-auto px-4 pb-4">
      {props.phone && <PhoneNumber phone={props.phone} onSave={props.onPhone} />}
      <ul className="divide-y border-y">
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
      {asking ? (
        <div className="mt-4 space-y-3">
          <p>
            This clears the chat and these orders from this browser. The shop still has your orders,
            but you won't see their updates here.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={props.onStartAgain}>
              Start a new chat
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
              Keep this one
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setAsking(true)}
          className="mt-3 -ml-2.5 text-muted-foreground"
        >
          Start a new chat
        </Button>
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
