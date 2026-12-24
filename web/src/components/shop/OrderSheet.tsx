import NumberFlow from "@number-flow/react";
import { cn } from "cn";
import { Copy, MessageCircle, Minus, Phone, Plus, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { Extras } from "@/components/shop/Extras";
import { Offer } from "@/components/shop/Offer";
import { Money } from "@/components/shop/Money";
import { Sending } from "@/components/shop/Sending";
import { PartPicker } from "@/components/shop/PartPicker";
import { PartPhoto } from "@/components/PartPhoto";
import { Status } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import {
  inStock,
  rupees,
  when,
  type LineEdit,
  type Part,
  type ShopLine,
  type ShopOrder,
} from "@/lib/api";

export const LANGUAGE = { en: "English", ta: "Tamil", hi: "Hindi" };
const REASONS = [
  "Out of stock",
  "We don't sell this part",
  "Customer cancelled",
  "Customer didn't reply",
  "Can't read the order",
];

const CANCEL_REASONS = ["Customer cancelled", "Part is damaged or missing", "Approved by mistake"];

const asEdit = (line: ShopLine): LineEdit => ({
  line_id: line.id,
  part_id: line.part_id,
  qty: line.qty,
});

/** Why an order can't be approved yet, or null when it can. */
export const blockerFor = (order: ShopOrder) => {
  const unfinished = order.lines.filter((line) => !line.part_id || !line.qty).length;
  const short = order.lines.filter((line) => line.part_id && line.qty && !line.stock_ok).length;
  if (unfinished) {
    return `${unfinished === 1 ? "One line still needs" : `${unfinished} lines still need`} a part or quantity.`;
  }
  if (order.offer?.status === "open") return "Waiting for the customer to answer.";
  if (order.offer && short) return "Waiting for stock.";
  if (short) return `Not enough stock for ${short === 1 ? "one line" : `${short} lines`}.`;
  return null;
};

export function OrderSheet(props: {
  /** Why the newest reply about this order never arrived, if it didn't. */
  undelivered: string | null;
  order: ShopOrder;
  parts: Part[];
  busy: boolean;
  error: string | null;
  declining: boolean;
  setDeclining: (open: boolean) => void;
  onSave: (lines: LineEdit[]) => void;
  onExtras: (discount: number, delivery: number) => void;
  onApprove: () => void;
  onDecline: (reason: string) => void;
  onCancel: (reason: string) => void;
  onAskAgain: () => void;
  onTakeOver: () => void;
  /** Run a payment, handing over, bill or stock step. */
  typing: boolean;
  setTyping: (on: boolean) => void;
  onMoney: (change: (order: ShopOrder) => Promise<ShopOrder>) => void;
  /** Show the messages, on screens where they aren't already beside the order. */
  onWrite: () => void;
  onNext: (() => void) | null;
}) {
  const [cancelling, setCancelling] = useState(false);
  const { order, busy } = props;
  const { can } = useApp();
  const undecided = order.status === "awaiting_approval";
  const sells = can("sell");
  // Someone who only packs can look, but not change anything here.
  const open = undecided && sells;
  const silent = order.status === "collecting";
  // Taken on the phone or at the counter, so nothing is sent.
  const inPerson = order.channel === "shop";
  const told = inPerson ? "" : " and the customer has been told";
  const edits = order.lines.map(asEdit);
  const change = (index: number, patch: Partial<LineEdit>) =>
    props.onSave(edits.map((edit, i) => (i === index ? { ...edit, ...patch } : edit)));
  const blocker = blockerFor(order);
  const partial = order.lines.some((line) => !line.part_id || !line.qty);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <article
          aria-label={`Order ${order.order_no}`}
          className="mx-auto max-w-2xl px-4 py-5 sm:px-7 sm:py-7"
        >
          <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 className="text-2xl leading-tight font-semibold">Order {order.order_no}</h2>
            <Status status={order.status} look={order.needs_person} />
          </header>
          <p className="mt-1 text-muted-foreground">
            {order.customer_name}, {when(order.created_at)}.{" "}
            {inPerson ? "Taken in person." : `Writes in ${LANGUAGE[order.language]}.`}
          </p>
          <Contact order={order} onWrite={sells ? props.onWrite : null} />
          {order.customer_note && (
            <p className="mt-3 rounded-lg bg-muted px-3.5 py-2 whitespace-pre-line wrap-anywhere">
              {order.customer_note}
            </p>
          )}

          {silent && (
            <div className="mt-5 rounded-xl bg-muted px-4 py-3">
              <h3 className="font-semibold">Waiting for the customer to answer</h3>
              {order.question && (
                <p className="mt-0.5 leading-relaxed whitespace-pre-line">{order.question}</p>
              )}
            </div>
          )}

          {undecided && order.notes.length > 0 && (
            <div className="mt-5 flex gap-3 rounded-xl bg-look-soft px-4 py-3 text-look">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">Check before you approve</h3>
                <ul className="leading-relaxed">
                  {order.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {sells && <Offer order={order} parts={props.parts} busy={busy} act={props.onMoney} />}

          <div className="mt-6 rounded-2xl shadow-card">
            <ul>
              {order.lines.map((line, index) => {
                const short = Boolean(line.part_id && line.qty && !line.stock_ok);
                return (
                  <li key={line.id} className="border-b px-4 py-4 sm:px-5">
                    {line.match_method !== "staff" || line.raw_text !== line.part_name ? (
                      <p className="mb-0.5 text-[0.8125rem] leading-relaxed wrap-anywhere text-muted-foreground">
                        Asked for <q>{line.raw_text}</q>
                        {line.vehicle &&
                          !line.raw_text
                            .toLowerCase()
                            .includes(line.vehicle.split(" ")[0].toLowerCase()) &&
                          ` for ${line.vehicle}`}
                      </p>
                    ) : null}
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3">
                        {(() => {
                          const part = props.parts.find((item) => item.id === line.part_id);
                          return part?.image ? <PartPhoto part={part} className="size-10" /> : null;
                        })()}
                        {open ? (
                          <PartPicker
                            parts={props.parts}
                            name={line.part_name}
                            disabled={busy}
                            onPick={(part) => change(index, { part_id: part.id })}
                          />
                        ) : (
                          <p className="py-1.5 text-[0.9375rem] font-medium">
                            {line.part_name ?? "No part chosen"}
                          </p>
                        )}
                      </div>
                      <p className="shrink-0 text-[0.9375rem] font-medium tabular-nums">
                        {line.line_total_paise ? rupees(line.line_total_paise) : ""}
                      </p>
                    </div>
                    {open && !line.part_id && line.candidates.length > 0 && (
                      <div className="mt-2.5 mb-1 flex flex-wrap items-center gap-2">
                        {line.candidates.map((candidate) => (
                          <Button
                            key={candidate.part_id}
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => change(index, { part_id: candidate.part_id })}
                            className="h-auto min-h-8 py-1 text-left whitespace-normal"
                          >
                            {candidate.name}
                          </Button>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 flex min-h-9 items-center gap-2">
                      <p
                        className={cn(
                          "mr-auto text-[0.8125rem] text-muted-foreground tabular-nums",
                          short && "font-medium text-destructive",
                        )}
                      >
                        {line.part_id
                          ? open
                            ? `${rupees(line.unit_price_paise ?? 0)} each, ${inStock(line)}`
                            : `${line.qty ?? "?"} x ${rupees(line.unit_price_paise ?? 0)}`
                          : ""}
                      </p>
                      {open && (
                        <Quantity
                          key={`${line.id}-${line.qty}`}
                          name={line.part_name ?? line.raw_text}
                          qty={line.qty}
                          disabled={busy}
                          onTyping={props.setTyping}
                          onChange={(qty) => change(index, { qty })}
                        />
                      )}
                      {open && order.lines.length > 1 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={busy}
                          onClick={() => props.onSave(edits.filter((_, i) => i !== index))}
                          aria-label={`Remove ${line.part_name ?? line.raw_text}`}
                          className="-mr-2 text-muted-foreground"
                        >
                          <X aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <Extras
              order={order}
              busy={busy}
              open={open}
              discounts={can("refund")}
              onSave={props.onExtras}
            />
            <div className="flex min-h-15 items-center justify-between gap-4 rounded-b-2xl bg-muted/60 px-4 py-2.5 sm:px-5">
              {open ? (
                <PartPicker
                  adding
                  parts={props.parts}
                  name={null}
                  disabled={busy}
                  onPick={(part) =>
                    props.onSave([...edits, { line_id: null, part_id: part.id, qty: 1 }])
                  }
                />
              ) : (
                <p className="font-medium">Total</p>
              )}
              <p className="flex items-baseline gap-3">
                {open && (
                  <span className="text-muted-foreground">
                    {partial ? "Total so far" : "Total"}
                  </span>
                )}
                <NumberFlow
                  value={order.total_paise / 100}
                  locales="en-IN"
                  format={{
                    style: "currency",
                    currency: "INR",
                    maximumFractionDigits: 2,
                    trailingZeroDisplay: "stripIfInteger",
                  }}
                  className="text-xl font-semibold tabular-nums"
                />
              </p>
            </div>
          </div>
          <Money
            order={order}
            busy={busy}
            act={props.onMoney}
            onCancel={() => setCancelling(true)}
          />
          <Sending order={order} busy={busy} problem={props.error} act={props.onMoney} />
        </article>
      </div>

      <footer className="shrink-0 border-t px-4 py-3 sm:px-7">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-end gap-x-4 gap-y-2.5">
          <p
            aria-live="polite"
            className={cn(
              "min-w-40 flex-1 text-[0.8125rem] leading-snug text-muted-foreground",
              (props.error || props.undelivered) && "text-destructive",
            )}
          >
            {props.error ??
              ((undecided || silent) && !sells
                ? "Someone at the counter answers and approves this order."
                : null) ??
              (silent ? "Ask once more, or finish the order yourself after a call." : null) ??
              (props.undelivered && !open
                ? `The customer hasn't been told. ${props.undelivered} Call them instead.`
                : null) ??
              (open
                ? (blocker ??
                  (inPerson
                    ? "Tell the customer yourself."
                    : `The customer is told in ${LANGUAGE[order.language]}.`))
                : order.status === "confirmed"
                  ? inPerson
                    ? "Taken in person. Tell the customer yourself."
                    : `The customer has been told in ${LANGUAGE[order.language]}.`
                  : order.status === "cancelled"
                    ? `Cancelled: ${order.notes.join(", ")}. The parts are back in stock${told}.`
                    : `Declined: ${order.notes.join(", ")}${told}.`)}
          </p>
          {silent && sells ? (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => props.setDeclining(true)}
                className="h-10"
              >
                Decline
              </Button>
              <Button variant="outline" disabled={busy} onClick={props.onTakeOver} className="h-10">
                Finish it myself
              </Button>
              <Button
                disabled={busy || !order.can_write}
                onClick={props.onAskAgain}
                className="h-10 flex-1 px-5 sm:flex-none"
              >
                Ask again
              </Button>
            </div>
          ) : open ? (
            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => props.setDeclining(true)}
                className="h-10"
              >
                Decline
                <Kbd className="max-lg:hidden">D</Kbd>
              </Button>
              <Button
                disabled={busy || blocker !== null || props.typing}
                onClick={props.onApprove}
                className="h-10 flex-1 px-5 tabular-nums sm:flex-none"
              >
                Approve {rupees(order.total_paise)}
                <Kbd className="bg-primary-foreground/15 text-primary-foreground max-lg:hidden">
                  ⌘↵
                </Kbd>
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              {order.status === "confirmed" && can("refund") && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setCancelling(true)}
                  className="h-10"
                >
                  Cancel order
                </Button>
              )}
              {props.onNext && (
                <Button autoFocus onClick={props.onNext} className="h-10 px-5">
                  Next order
                </Button>
              )}
            </div>
          )}
        </div>
      </footer>

      <Dialog open={props.declining} onOpenChange={props.setDeclining}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Decline order {order.order_no}?</DialogTitle>
            <DialogDescription>
              {!inPerson && "The customer is told the shop can't take it. "}The reason is only for
              your records.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {REASONS.map((reason) => (
              <Button
                key={reason}
                variant="outline"
                className="h-11 justify-start"
                onClick={() => {
                  props.setDeclining(false);
                  props.onDecline(reason);
                }}
              >
                {reason}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelling} onOpenChange={setCancelling}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Cancel order {order.order_no}?</DialogTitle>
            <DialogDescription>
              Its parts go back in stock{inPerson ? "" : " and the customer is told"}.{" "}
              {refundNote(order)}{" "}
              {order.says_paid && "They say they paid by UPI, so check your UPI app first."} This
              can't be undone. Choose a reason for your records.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {CANCEL_REASONS.map((reason) => (
              <Button
                key={reason}
                variant="outline"
                className="h-11 justify-start"
                onClick={() => {
                  setCancelling(false);
                  props.onCancel(reason);
                }}
              >
                {reason}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** What cancelling does with money already paid. */
function refundNote(order: ShopOrder) {
  const paid = order.payments.filter((payment) => payment.status === "paid");
  const sum = (online: boolean) =>
    paid
      .filter((payment) => (payment.method === "online") === online)
      .reduce((total, payment) => total + payment.amount_paise, 0);
  return [
    sum(true) && `${rupees(sum(true))} is refunded through Razorpay.`,
    sum(false) && `You give back ${rupees(sum(false))} yourself.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Every way to reach the customer about this order. */
function Contact({ order, onWrite }: { order: ShopOrder; onWrite: (() => void) | null }) {
  const phone = order.customer_phone;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {phone ? (
        <>
          <Button variant="outline" size="sm" asChild>
            <a href={`tel:${phone}`}>
              <Phone aria-hidden="true" />
              <span className="sr-only">Call</span>
              <span className="tabular-nums">{phone}</span>
            </a>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy number"
            onClick={() =>
              void navigator.clipboard.writeText(phone).then(
                () => toast("Number copied"),
                () => toast("Couldn't copy the number"),
              )
            }
          >
            <Copy aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={`https://wa.me/${phone.slice(1)}`} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" />
              Open in WhatsApp
            </a>
          </Button>
        </>
      ) : (
        <p className="text-[0.8125rem] text-muted-foreground">They haven't left a phone number.</p>
      )}
      {order.can_write && onWrite && (
        <Button variant="outline" size="sm" onClick={onWrite} className="xl:hidden">
          Write to them
        </Button>
      )}
    </div>
  );
}

function Quantity(props: {
  name: string;
  qty: number | null;
  disabled: boolean;
  onTyping: (on: boolean) => void;
  onChange: (qty: number) => void;
}) {
  const { disabled, onTyping } = props;
  const saved = props.qty?.toString() ?? "";
  const [text, setText] = useState(saved);
  const sent = useRef<string | null>(null);
  const changed = text !== saved;
  const save = () => {
    const qty = Number(text);
    if (disabled || sent.current === text || !changed) return;
    if (qty < 1) return setText(saved);
    sent.current = text;
    props.onChange(qty);
  };
  // Wait for typing to stop, so 12 isn't saved as 1 first.
  useEffect(() => {
    if (disabled || !changed || Number(text) < 1) return;
    if (sent.current === text) {
      // It came back unsaved, and the reason shows below. Trying the same again won't help.
      sent.current = null;
      setText(saved);
      return;
    }
    const timer = setTimeout(save, 500);
    return () => clearTimeout(timer);
  }, [text, disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    onTyping(changed);
    return () => onTyping(false);
  }, [changed, onTyping]);
  const step = (by: number) => setText(String(Math.max(1, (Number(text) || 0) + by)));
  const button =
    "grid size-9 place-items-center text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40";
  return (
    <div
      className={cn(
        "flex overflow-hidden rounded-lg shadow-control",
        !props.qty && "ring-2 ring-look",
      )}
    >
      <button
        type="button"
        className={button}
        disabled={props.disabled || Number(text) <= 1}
        onClick={() => step(-1)}
      >
        <Minus className="size-3.5" aria-hidden="true" />
        <span className="sr-only">One less {props.name}</span>
      </button>
      <input
        inputMode="numeric"
        value={text}
        placeholder="?"
        disabled={props.disabled}
        aria-label={`Quantity of ${props.name}`}
        onChange={(event) => setText(event.target.value.replace(/\D/g, "").slice(0, 4))}
        onBlur={save}
        onKeyDown={(event) => event.key === "Enter" && save()}
        className="w-9 bg-transparent text-center text-base font-medium tabular-nums outline-none focus-visible:bg-accent sm:text-sm"
      />
      <button type="button" className={button} disabled={props.disabled} onClick={() => step(1)}>
        <Plus className="size-3.5" aria-hidden="true" />
        <span className="sr-only">One more {props.name}</span>
      </button>
    </div>
  );
}
