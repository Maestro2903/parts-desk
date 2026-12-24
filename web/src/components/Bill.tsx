import { cn } from "cn";
import { owing, rupees, type PayState, type Slip } from "@/lib/api";

const NOTE: Record<Slip["status"], string> = {
  collecting: "Waiting for your answer",
  awaiting_approval: "Waiting for the shop to approve",
  confirmed: "Approved by the shop",
  rejected: "The shop couldn't take this order",
  cancelled: "Cancelled",
};

const PAID: Partial<Record<PayState, string>> = {
  unpaid: "Not paid yet",
  paid: "Paid",
  refund_due: "The shop will return your money",
  refunding: "Your money is on its way back",
  refunded: "Your money was returned",
};

/** To the page where the order is paid and its bill is kept. */
export function BillLink({ slip }: { slip: Slip }) {
  if (!slip.token) return null;
  const pay = owing(slip.pay_state);
  // Cancelled before anyone paid or made a bill, so the page has nothing on it.
  if (slip.status === "cancelled" && !slip.pay_state && !slip.bill_no) return null;
  return (
    <a
      href={`/bill/${slip.token}`}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "mt-3 flex h-10 w-full items-center justify-center rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pay
          ? "bg-primary text-primary-foreground hover:bg-primary/90"
          : "shadow-control hover:bg-accent",
      )}
    >
      {slip.address?.open && !slip.address.now
        ? "Add your address"
        : pay
          ? slip.paid_paise
            ? `Pay ${rupees(slip.due_paise)}`
            : "Pay now"
          : "See the bill"}
    </a>
  );
}

/** What the parts with a price come to, with the discount and delivery. */
export const slipTotal = (slip: Slip) => {
  const settled = slip.lines.filter((line) => line.settled);
  const parts = settled.reduce((sum, line) => sum + (line.line_total_paise ?? 0), 0);
  return Math.max(0, parts - slip.discount_paise) + slip.delivery_paise;
};

/** The order as a paper bill. It turns into the yellow customer copy once confirmed. */
export function Bill({ slip, children }: { slip: Slip; children?: React.ReactNode }) {
  const settled = slip.lines.filter((line) => line.settled);
  const total = slipTotal(slip);
  const done = slip.status === "confirmed";
  const left = `${rupees(slip.paid_paise)} paid, ${rupees(slip.due_paise)} left.`;
  return (
    <section aria-label={`Order ${slip.order_no}`} className="bill w-full max-w-sm">
      <div
        className={cn(
          "rounded-t-xl px-5 pt-4 pb-6 transition-colors duration-500",
          done
            ? "bg-paper text-ink [--line:var(--rule)]"
            : "bg-bubble [--line:var(--border)] dark:[--line:#343836]",
        )}
      >
        <header className="flex items-baseline justify-between gap-4 pb-3">
          <h3 className="text-base font-semibold">Order</h3>
          <p
            className={cn(
              "font-semibold tabular-nums",
              done ? "text-serial" : "text-muted-foreground",
            )}
          >
            No. {slip.order_no}
          </p>
        </header>
        <ul className="border-t border-(--line)">
          {slip.lines.map((line) => (
            <li
              key={line.id}
              className="flex items-baseline justify-between gap-4 border-b border-dashed border-(--line) py-2.5"
            >
              <span className="min-w-0">
                <span className="block leading-snug font-medium wrap-anywhere">{line.name}</span>
                <span
                  className={cn(
                    "text-[0.8125rem] tabular-nums",
                    !done && (line.short ? "font-medium text-look" : "text-muted-foreground"),
                  )}
                >
                  {line.settled
                    ? `${line.qty} x ${rupees(line.unit_price_paise ?? 0)}`
                    : line.short
                      ? "Not enough stock, the shop will check"
                      : "The shop will check this one"}
                </span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {line.settled && rupees(line.line_total_paise ?? 0)}
              </span>
            </li>
          ))}
        </ul>
        {[
          ["Discount", slip.discount_paise ? `-${rupees(slip.discount_paise)}` : null],
          ["Delivery", slip.delivery_paise ? rupees(slip.delivery_paise) : null],
        ].map(
          ([label, amount]) =>
            amount && (
              <p key={label} className="flex justify-between gap-4 pt-2.5 tabular-nums">
                <span>{label}</span>
                <span className="font-medium">{amount}</span>
              </p>
            ),
        )}
        <div className="flex items-baseline justify-between gap-4 pt-3">
          <p className="font-medium">
            {settled.length < slip.lines.length ? "Total so far" : "Total"}
          </p>
          <p className="text-xl font-semibold tabular-nums">{total ? rupees(total) : ""}</p>
        </div>
        <div className="mt-2.5 flex min-h-9 items-center justify-between gap-3">
          <p role="status" className={cn("text-[0.8125rem]", !done && "text-muted-foreground")}>
            {slip.status === "confirmed" && (slip.parcel || (slip.ready && !slip.handed_over))
              ? `${slip.parcel ? (slip.parcel.delivered_at ? "Delivered." : "On the way.") : slip.address ? "Packed." : "Ready to collect."} ${slip.pay_state === "paid" ? "Paid." : slip.pay_state === "part" ? left : "Not paid yet."}`
              : slip.pay_state === "part"
                ? left
                : ((slip.pay_state && PAID[slip.pay_state]) ?? NOTE[slip.status])}
          </p>
          {(done || slip.status === "rejected") && (
            <p
              className={cn(
                "stamp shrink-0 rounded-sm border-2 px-2 py-0.5 text-sm font-bold",
                done ? "border-[#0b6b50] text-[#0b6b50]" : "border-destructive text-destructive",
              )}
            >
              {done ? "Confirmed" : "Declined"}
            </p>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}
