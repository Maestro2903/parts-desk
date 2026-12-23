import { cn } from "cn";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PartPicker } from "@/components/shop/PartPicker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { rupees, when, type LineEdit, type Part, type ShopLine, type ShopOrder } from "@/lib/api";

const LANGUAGE = { en: "English", ta: "Tamil", hi: "Hindi" };
const REASONS = [
  "Out of stock",
  "We don't sell this part",
  "Customer cancelled",
  "Can't read the order",
];

const asEdit = (line: ShopLine): LineEdit => ({
  line_id: line.id,
  part_id: line.part_id,
  qty: line.qty,
});

export function OrderSheet(props: {
  order: ShopOrder;
  parts: Part[];
  busy: boolean;
  error: string | null;
  onSave: (lines: LineEdit[]) => void;
  onApprove: () => void;
  onDecline: (reason: string) => void;
  onNext: (() => void) | null;
}) {
  const { order, busy } = props;
  const [declining, setDeclining] = useState(false);
  const open = order.status === "awaiting_approval";
  const edits = order.lines.map(asEdit);
  const change = (index: number, patch: Partial<LineEdit>) =>
    props.onSave(edits.map((edit, i) => (i === index ? { ...edit, ...patch } : edit)));

  const unfinished = order.lines.filter((line) => !line.part_id || !line.qty).length;
  const short = order.lines.filter((line) => line.part_id && line.qty && !line.stock_ok).length;
  const blocker = unfinished
    ? `${unfinished === 1 ? "One line still needs" : `${unfinished} lines still need`} a part or quantity.`
    : short
      ? `Not enough stock for ${short === 1 ? "one line" : `${short} lines`}. Lower the quantity or change the part.`
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
        <article
          aria-label={`Order ${order.order_no}`}
          className="sheet mx-auto max-w-3xl px-5 pt-7 pb-6 text-ink sm:px-7"
        >
          <header className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl leading-tight font-bold">{order.customer_name}</h2>
              <p className="text-[0.9375rem]">
                Ordered {when(order.created_at)}, replies in {LANGUAGE[order.language]}
              </p>
            </div>
            <p className="text-2xl leading-tight font-bold whitespace-nowrap text-serial tabular-nums">
              No. {order.order_no}
            </p>
          </header>

          {open && order.notes.length > 0 && (
            <div className="mt-4 rounded-md bg-look-soft px-4 py-3 text-look">
              <h3 className="font-bold">Check before you approve</h3>
              <ul className="mt-0.5 space-y-0.5 leading-snug">
                {order.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          <ul className="mt-5 border-t border-rule">
            {order.lines.map((line, index) => (
              <li key={line.id} className="border-b border-rule py-4">
                {line.match_method !== "staff" || line.raw_text !== line.part_name ? (
                  <p className="mb-1.5 leading-snug wrap-anywhere">
                    Customer wrote <q className="font-semibold">{line.raw_text}</q>
                    {line.vehicle &&
                      !line.raw_text
                        .toLowerCase()
                        .includes(line.vehicle.split(" ")[0].toLowerCase()) && (
                        <> for {line.vehicle}</>
                      )}
                  </p>
                ) : null}
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2.5 sm:grid-cols-[1fr_auto_6.5rem]">
                  <div className="col-span-2 sm:col-span-1">
                    {open ? (
                      <PartPicker
                        parts={props.parts}
                        name={line.part_name}
                        disabled={busy}
                        onPick={(part) => change(index, { part_id: part.id })}
                      />
                    ) : (
                      <p className="font-semibold">{line.part_name ?? "No part chosen"}</p>
                    )}
                  </div>
                  {open ? (
                    <Quantity
                      key={`${line.id}-${line.qty}`}
                      name={line.part_name ?? line.raw_text}
                      qty={line.qty}
                      disabled={busy}
                      onChange={(qty) => change(index, { qty })}
                    />
                  ) : (
                    <p className="tabular-nums">
                      {line.qty} x {rupees(line.unit_price_paise ?? 0)}
                    </p>
                  )}
                  <p className="text-right text-lg font-bold tabular-nums">
                    {line.line_total_paise ? rupees(line.line_total_paise) : ""}
                  </p>
                </div>

                {open && !line.part_id && line.candidates.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="text-[0.9375rem]">Close matches:</span>
                    {line.candidates.map((candidate) => (
                      <button
                        key={candidate.part_id}
                        type="button"
                        disabled={busy}
                        onClick={() => change(index, { part_id: candidate.part_id })}
                        className="min-h-9 rounded-full border border-ink/50 px-3 text-left text-[0.9375rem] outline-none hover:bg-ink hover:text-paper focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-60"
                      >
                        {candidate.name}
                      </button>
                    ))}
                  </div>
                )}

                {open && (
                  <div className="mt-1 flex min-h-9 items-center justify-between gap-3 text-[0.9375rem]">
                    <p
                      className={cn(
                        line.part_id && line.qty && !line.stock_ok && "font-semibold text-serial",
                      )}
                    >
                      {line.part_id
                        ? `${rupees(line.unit_price_paise ?? 0)} each, ${line.stock_qty ? `${line.stock_qty} in stock` : "out of stock"}`
                        : ""}
                    </p>
                    {order.lines.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => props.onSave(edits.filter((_, i) => i !== index))}
                        className="flex h-9 items-center gap-1.5 rounded-md px-2 outline-none hover:bg-ink/8 focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-60"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Remove
                        <span className="sr-only">{line.part_name ?? line.raw_text}</span>
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {open && (
            <div className="mt-2 -ml-3">
              <PartPicker
                adding
                parts={props.parts}
                name={null}
                disabled={busy}
                onPick={(part) =>
                  props.onSave([...edits, { line_id: null, part_id: part.id, qty: 1 }])
                }
              />
            </div>
          )}

          <div className="mt-4 flex items-end justify-between gap-4">
            <p className="text-xl font-bold">{unfinished ? "Total so far" : "Total"}</p>
            <p className={cn("text-3xl font-bold tabular-nums", busy && "opacity-50")}>
              {rupees(order.total_paise)}
            </p>
          </div>

          {!open && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
              <p>
                {order.status === "confirmed"
                  ? `The customer has been told in ${LANGUAGE[order.language]}.`
                  : `Declined: ${order.notes.join(", ")}. The customer has been told.`}
              </p>
              <p
                className={cn(
                  "stamp border-[3px] px-4 py-1 text-2xl font-bold",
                  order.status === "confirmed"
                    ? "border-primary text-primary"
                    : "border-serial text-serial",
                )}
              >
                {order.status === "confirmed" ? "Confirmed" : "Declined"}
              </p>
            </div>
          )}
        </article>
      </div>

      <footer className="shrink-0 border-t bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-6">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <p
            aria-live="polite"
            className={cn(
              "min-w-48 flex-1 text-[0.9375rem] leading-snug",
              props.error && "text-destructive",
            )}
          >
            {props.error ??
              (open ? (blocker ?? "Approving takes the stock and tells the customer.") : "")}
          </p>
          {open ? (
            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setDeclining(true)}
                className="h-11 px-5 text-base"
              >
                Decline
              </Button>
              <Button
                disabled={busy || blocker !== null}
                onClick={props.onApprove}
                className="h-11 flex-1 px-6 text-base font-semibold tabular-nums sm:flex-none"
              >
                Approve {rupees(order.total_paise)}
              </Button>
            </div>
          ) : (
            props.onNext && (
              <Button onClick={props.onNext} className="h-11 px-6 text-base font-semibold">
                Next order
              </Button>
            )
          )}
        </div>
      </footer>

      <Dialog open={declining} onOpenChange={setDeclining}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle className="text-xl">Decline order {order.order_no}?</DialogTitle>
            <DialogDescription className="text-base">
              The customer is told the shop can't take it. The reason is only for your records.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {REASONS.map((reason) => (
              <Button
                key={reason}
                variant="outline"
                className="h-11 justify-start text-base"
                onClick={() => {
                  setDeclining(false);
                  props.onDecline(reason);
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

function Quantity(props: {
  name: string;
  qty: number | null;
  disabled: boolean;
  onChange: (qty: number) => void;
}) {
  const [text, setText] = useState(props.qty?.toString() ?? "");
  // Wait for typing to stop, so 12 isn't saved as 1 first.
  useEffect(() => {
    const qty = Number(text);
    if (!Number.isInteger(qty) || qty < 1 || qty > 9999 || qty === props.qty) return;
    const timer = setTimeout(() => props.onChange(qty), 500);
    return () => clearTimeout(timer);
  });
  const step = (by: number) => setText(String(Math.max(1, (Number(text) || 0) + by)));
  const button =
    "grid size-11 place-items-center outline-none hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-40";
  return (
    <div
      className={cn(
        "flex w-fit overflow-hidden rounded-md border border-ink/35 bg-white/45",
        !props.qty && "border-2 border-serial",
      )}
    >
      <button
        type="button"
        className={button}
        disabled={props.disabled || Number(text) <= 1}
        onClick={() => step(-1)}
      >
        <Minus className="size-4" aria-hidden="true" />
        <span className="sr-only">One less {props.name}</span>
      </button>
      <input
        inputMode="numeric"
        value={text}
        placeholder="?"
        disabled={props.disabled}
        aria-label={`Quantity of ${props.name}`}
        onChange={(event) => setText(event.target.value.replace(/\D/g, "").slice(0, 4))}
        className="w-11 bg-transparent text-center text-lg font-bold tabular-nums outline-none focus-visible:bg-white"
      />
      <button type="button" className={button} disabled={props.disabled} onClick={() => step(1)}>
        <Plus className="size-4" aria-hidden="true" />
        <span className="sr-only">One more {props.name}</span>
      </button>
    </div>
  );
}
