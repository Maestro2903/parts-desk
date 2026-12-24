import { cn } from "cn";
import { FileText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { day } from "@/components/BillPaper";
import { OpenBill } from "@/components/shop/BillPreview";
import { field } from "@/components/shop/PartForm";
import { STATES } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  billFile,
  cannotWrite,
  giveBack,
  handOver,
  keepOrder,
  makeBill,
  notPaid,
  markPaid,
  owing,
  payPage,
  readyToCollect,
  rupees,
  saveBillTo,
  sendPayLink,
  type News,
  type Payment,
  type PayMethod,
  type PayState,
  type ShopOrder,
} from "@/lib/api";

export const METHOD: Record<PayMethod, string> = {
  online: "Online",
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  bank: "Bank transfer",
};
const LOOK: Record<PayState, [string, string]> = {
  unpaid: ["Not paid", "bg-[#e29a1f]"],
  part: ["Part paid", "bg-[#e29a1f]"],
  paid: ["Paid", "bg-[#17966c]"],
  refund_due: ["Money to return", "bg-[#d5453b]"],
  refunding: ["Refund on its way", "bg-[#3b82f6]"],
  refunded: ["Refunded", "bg-input"],
};

export function PayStatus({ state, plain }: { state: PayState; plain?: boolean }) {
  const [label, colour] = LOOK[state];
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap",
        !plain && "h-6 rounded-md px-2 shadow-control",
      )}
    >
      <span className={cn("size-2 rounded-[3px]", colour)} aria-hidden="true" />
      {label}
    </span>
  );
}

/** What each piece of news is called in the list and in a notice. */
export const NEWS: Record<News, { label: string; told: (name: string) => string }> = {
  replied: { label: "Customer replied", told: (name) => `${name} replied` },
  cancelled: { label: "Customer cancelled", told: (name) => `${name} cancelled their order` },
  cancel_asked: { label: "Asked to cancel", told: (name) => `${name} asked to cancel` },
  paid: { label: "Just paid", told: (name) => `${name} paid` },
  says_paid: { label: "Says they paid", told: (name) => `${name} says they paid by UPI` },
  paid_late: {
    label: "Paid after cancelling",
    told: (name) => `${name} paid for a cancelled order`,
  },
  paid_twice: { label: "Paid twice", told: (name) => `${name} paid twice` },
};

type Act = (change: (order: ShopOrder) => Promise<ShopOrder>) => void;

/** Payment, handing over and the bill of one approved order. */
export function Money(props: { order: ShopOrder; busy: boolean; act: Act; onCancel: () => void }) {
  const { order, busy, act } = props;
  const { can } = useApp();
  const [taking, setTaking] = useState(false);
  const [detailing, setDetailing] = useState(false);
  if (!order.payable || (order.status === "cancelled" && !order.payments.length && !order.bill_no))
    return null;
  const confirmed = order.status === "confirmed";
  const paid = order.payments.filter((payment) => payment.status === "paid");
  const due = owing(order.pay_state);
  const taker = can("take_money");
  // While the order stands, only a payment that was one too many can go back.
  const over = order.paid_paise - order.total_paise;
  const returnable = (payment: Payment) =>
    can("refund") && payment.status === "paid" && (!confirmed || payment.amount_paise <= over);
  const news = order.news;

  return (
    <section aria-label="Payment and bill" className="mt-6 space-y-4">
      {news === "cancel_asked" && confirmed && (
        <Notice
          title="The customer asked to cancel"
          text={
            order.pay_state === "paid"
              ? "They have already paid, so it's the shop's decision."
              : "They have the parts, a bill or say they paid, so it's the shop's decision."
          }
        >
          {can("refund") && (
            <Button size="sm" disabled={busy} onClick={props.onCancel}>
              Cancel order
            </Button>
          )}
          {can("sell") && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(keepOrder)}>
              Keep the order
            </Button>
          )}
        </Notice>
      )}
      {order.says_paid && due && taker && (
        <Notice
          title="The customer says they paid by UPI"
          text={`Look for ${rupees(order.due_paise)} in your UPI app before you confirm it.`}
        >
          <Button size="sm" disabled={busy} onClick={() => act((now) => markPaid(now, "upi", ""))}>
            Money received
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(notPaid)}>
            Not received
          </Button>
        </Notice>
      )}
      {(news === "paid_late" || news === "paid_twice") && paid.length > 0 && (
        <Notice
          title={news === "paid_late" ? "Paid after it was cancelled" : "Paid twice"}
          text={
            news === "paid_late"
              ? "Send the money back below."
              : "Send one of the payments back below."
          }
        />
      )}

      <div className="rounded-2xl shadow-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:px-5">
          <h3 className="mr-auto font-semibold">Payment</h3>
          {order.pay_state && <PayStatus state={order.pay_state} />}
        </div>
        {order.payments.length > 0 && (
          <ul className="border-t">
            {order.payments.map((payment) => (
              <Paid
                key={payment.id}
                payment={payment}
                busy={busy}
                onReturn={
                  returnable(payment) ? () => act((now) => giveBack(now, payment.id)) : null
                }
              />
            ))}
          </ul>
        )}
        {order.pay_state === "part" && (
          <p className="flex justify-between gap-4 border-t px-4 py-3 font-medium tabular-nums sm:px-5">
            <span>Left to pay</span>
            <span>{rupees(order.due_paise)}</span>
          </p>
        )}
        {due && taker && (
          <div className="flex flex-wrap gap-2 border-t px-4 py-3 sm:px-5">
            <Button size="sm" disabled={busy} onClick={() => setTaking(true)}>
              Take payment
            </Button>
            {order.can_write && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(async (now) => {
                    const next = await sendPayLink(now);
                    toast("Payment link sent");
                    return next;
                  })
                }
              >
                Send payment link
              </Button>
            )}
            <ShareLink order={order} />
            {!order.can_write && (
              <p className="basis-full text-[0.8125rem] text-muted-foreground">
                {cannotWrite(order)} Share the link yourself.
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3 sm:px-5">
          <p className="basis-full text-[0.8125rem] text-muted-foreground tabular-nums">
            {order.handed_over_at
              ? `${order.shipment?.sent_at && !order.shipment.returned_at ? "Sent" : "Handed over"} ${day(order.handed_over_at)}`
              : confirmed
                ? order.ready_at
                  ? `Ready since ${day(order.ready_at)}`
                  : order.to_send
                    ? "Not sent yet"
                    : "Not packed yet"
                : "Never handed over"}
            {order.bill_no ? `, bill ${order.bill_no}` : ""}
          </p>
          {order.bill_missing && (
            <p className="basis-full text-[0.8125rem] text-look">
              No bill yet. {order.bill_missing}
              {taker && " Add them under Bill details."}
            </p>
          )}
          {!order.bill_no && confirmed && taker && (
            <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDetailing(true)}>
                Bill details
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(makeBill)}>
                Make bill
              </Button>
            </>
          )}
          {order.bill_no && !taker && (
            <Button size="sm" variant="outline" asChild>
              <a href={billFile(order.id, "bill")} target="_blank" rel="noreferrer">
                <FileText aria-hidden="true" />
                Open bill
              </a>
            </Button>
          )}
          {order.bill_no && taker && (
            <OpenBill orderId={order.id} number={order.bill_no} kind="bill" />
          )}
          {order.bill_no && !due && taker && <ShareLink order={order} />}
          {order.credit_no && taker && (
            <OpenBill orderId={order.id} number={order.credit_no} kind="credit" />
          )}
          {confirmed &&
            can("pack") &&
            !order.to_send &&
            !order.ready_at &&
            !order.handed_over_at && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(async (now) => {
                    const next = await readyToCollect(now);
                    toast(
                      now.channel === "shop"
                        ? "Saved. Tell the customer yourself"
                        : "The customer has been told to come",
                    );
                    return next;
                  })
                }
              >
                Ready to collect
              </Button>
            )}
          {confirmed && can("pack") && !order.handed_over_at && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(handOver)}>
              {order.to_send ? "Collected at the shop" : "Hand over"}
            </Button>
          )}
        </div>
      </div>

      <Dialog open={taking} onOpenChange={setTaking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Take payment</DialogTitle>
            <DialogDescription>
              Do this once you have the money. {rupees(order.due_paise)} is left to pay. For part of
              it, change the amount and take the rest later.
            </DialogDescription>
          </DialogHeader>
          <Take
            due={order.due_paise}
            billed={!order.bill_missing}
            onTake={(method, note, amount) => {
              setTaking(false);
              act((now) => markPaid(now, method, note, amount));
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={detailing} onOpenChange={setDetailing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Who is the bill for?</DialogTitle>
            <DialogDescription>
              Kept for this customer's next bills too. Leave a box empty if you don't need it.
            </DialogDescription>
          </DialogHeader>
          <Details
            order={order}
            busy={busy}
            onSave={(form) => {
              setDetailing(false);
              act((now) => saveBillTo(now, form));
            }}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** For customers the app can't write to: staff send the page from their own phone. */
function ShareLink({ order }: { order: ShopOrder }) {
  const link = payPage(order);
  const text = owing(order.pay_state)
    ? `Order #${order.order_no}, ${rupees(order.due_paise)} to pay: ${link}`
    : `Bill ${order.bill_no} for order #${order.order_no}: ${link}`;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void navigator.clipboard.writeText(link).then(
            () => toast("Link copied"),
            () => toast.error("Couldn't copy the link"),
          )
        }
      >
        {owing(order.pay_state) ? "Copy link" : "Copy bill link"}
      </Button>
      {!order.can_write && order.customer_phone && (
        <Button size="sm" variant="outline" asChild>
          <a
            href={`https://wa.me/${order.customer_phone.slice(1)}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noreferrer"
          >
            Share on WhatsApp
          </a>
        </Button>
      )}
    </>
  );
}

function Notice(props: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-look-soft px-4 py-3">
      <h3 className="font-semibold text-look">{props.title}</h3>
      <p className="text-look">{props.text}</p>
      {props.children && <div className="mt-2.5 flex flex-wrap gap-2">{props.children}</div>}
    </div>
  );
}

function Paid(props: { payment: Payment; busy: boolean; onReturn: (() => void) | null }) {
  const { payment } = props;
  const [sure, setSure] = useState(false);
  const online = payment.method === "online";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 last:border-0 sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="font-medium tabular-nums">
          {rupees(payment.amount_paise)}
          <span className="ml-2 font-normal text-muted-foreground">
            {METHOD[payment.method]}, {day(payment.paid_at)}
          </span>
        </p>
        {payment.note && (
          <p className="text-[0.8125rem] wrap-anywhere text-muted-foreground">{payment.note}</p>
        )}
        {payment.refund_error ? (
          <p role="alert" className="text-[0.8125rem] text-destructive">
            Refund not sent. {payment.refund_error}
            {payment.status === "refunding" && " It will be tried again in a few minutes."}
          </p>
        ) : (
          payment.status !== "paid" && (
            <p className="text-[0.8125rem] text-muted-foreground">
              {payment.status === "refunding"
                ? "Refund on its way. It can take 5 to 7 working days."
                : `Returned ${day(payment.refunded_at!)}`}
            </p>
          )
        )}
      </div>
      {props.onReturn &&
        (sure ? (
          <div className="flex gap-2">
            <Button size="sm" disabled={props.busy} onClick={props.onReturn}>
              {online ? "Yes, send it back" : "Yes, I gave it back"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
              No
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" disabled={props.busy} onClick={() => setSure(true)}>
            {online ? "Send money back" : "Money returned"}
          </Button>
        ))}
    </li>
  );
}

function Take(props: {
  due: number;
  /** Nothing is missing for the bill. */
  billed: boolean;
  onTake: (method: PayMethod, note: string, amount: number) => void;
}) {
  const { due } = props;
  const [text, setText] = useState(String(due / 100));
  const [note, setNote] = useState("");
  const amount = Math.round(Number(text) * 100);
  const wrong = !amount
    ? "Enter how much you got."
    : amount > due
      ? `Only ${rupees(due)} is left to pay.`
      : null;
  return (
    <div className="space-y-4">
      <label className="grid gap-1.5 font-medium">
        Amount
        <span className="flex h-12 items-center rounded-lg bg-muted px-3.5 text-lg focus-within:bg-card focus-within:ring-2 focus-within:ring-ring">
          ₹
          <input
            inputMode="decimal"
            value={text}
            aria-invalid={wrong !== null}
            aria-describedby="take-left"
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              const next = event.target.value;
              if (/^\d{0,8}(\.\d{0,2})?$/.test(next)) setText(next);
            }}
            className="min-w-0 flex-1 bg-transparent pl-1.5 font-semibold tabular-nums outline-none"
          />
        </span>
        <span
          id="take-left"
          role="status"
          className={cn(
            "min-h-5 text-[0.8125rem] font-normal text-muted-foreground",
            wrong && "text-destructive",
          )}
        >
          {wrong ??
            (amount < due
              ? `${rupees(due - amount)} will be left to pay.`
              : props.billed
                ? "This pays it off, and the bill is made."
                : "This pays it off. The bill still needs their name and address.")}
        </span>
      </label>
      <label className="grid gap-1.5 font-medium">
        Note
        <input
          value={note}
          maxLength={40}
          placeholder="Optional, such as the UPI number"
          onChange={(event) => setNote(event.target.value)}
          className={field}
        />
      </label>
      <div>
        <p className="mb-1.5 font-medium">How did they pay?</p>
        <div className="grid grid-cols-2 gap-2">
          {(["cash", "upi", "card", "bank"] as const).map((method) => (
            <Button
              key={method}
              variant="outline"
              className="h-11"
              disabled={wrong !== null}
              onClick={() => props.onTake(method, note.trim(), amount)}
            >
              {METHOD[method]}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Details(props: {
  order: ShopOrder;
  busy: boolean;
  onSave: (to: { name: string; address: string; gstin: string; state: string }) => void;
}) {
  const old = props.order.bill_to;
  const [state, setState] = useState(old.state || "same");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? "").trim();
        props.onSave({
          name: text("name"),
          address: text("address"),
          gstin: text("gstin"),
          state: state === "same" ? "" : state,
        });
      }}
    >
      <label className="grid gap-1.5 font-medium">
        Name
        <input
          name="name"
          maxLength={90}
          defaultValue={old.name}
          placeholder={props.order.customer_name}
          className={field}
        />
      </label>
      <label className="grid gap-1.5 font-medium">
        Address
        <textarea
          name="address"
          rows={3}
          maxLength={250}
          defaultValue={old.address}
          className={cn(field, "h-auto resize-y py-2")}
        />
      </label>
      <label className="grid gap-1.5 font-medium">
        GSTIN
        <input
          name="gstin"
          maxLength={15}
          defaultValue={old.gstin}
          autoCapitalize="characters"
          className={cn(field, "uppercase")}
        />
      </label>
      <div className="grid gap-1.5 font-medium">
        <span id="to-state">Place of supply</span>
        <Select value={state} onValueChange={setState}>
          <SelectTrigger aria-labelledby="to-state" className="h-10! w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="same">Where the parts are delivered or collected</SelectItem>
            {STATES.map(([code, name]) => (
              <SelectItem key={code} value={code}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-[0.8125rem] font-normal text-muted-foreground">
          Pick a state only if your accountant says it should be another one.
        </span>
      </div>
      <Button type="submit" disabled={props.busy} className="h-10 w-full">
        Save details
      </Button>
    </form>
  );
}
