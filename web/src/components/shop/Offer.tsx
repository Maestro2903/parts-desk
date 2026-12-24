import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PartPicker } from "@/components/shop/PartPicker";
import { Button } from "@/components/ui/button";
import {
  answerOffer,
  askAgain,
  cannotWrite,
  draftOffer,
  free,
  inStock,
  sendOffer,
  until,
  when,
  type OfferDraft,
  type OfferLine,
  type Part,
  type ShopOrder,
} from "@/lib/api";

type Act = (change: (order: ShopOrder) => Promise<ShopOrder>) => void;
type Props = { order: ShopOrder; parts: Part[]; busy: boolean; act: Act };

/** What to do when the shelf has less than the customer asked for. */
export function Offer(props: Props) {
  const { order } = props;
  if (order.status !== "awaiting_approval") return null;
  const ready = order.lines.every((line) => line.part_id && line.qty);
  const short = ready && order.lines.some((line) => !line.stock_ok);
  if (order.offer?.status === "open") return <Asked {...props} />;
  if (order.offer && !short) {
    return (
      <Card title="The stock is back">
        <p>They chose to wait for this order. You can approve it now.</p>
      </Card>
    );
  }
  if (order.offer) {
    return (
      <Card title="Waiting for stock">
        <p>
          They want to wait for the full order. An alert appears when there is enough. To ask about
          something else, change the parts below.
        </p>
      </Card>
    );
  }
  if (order.held_until && !short) {
    return (
      <Card title="They said yes">
        <p>
          These parts are kept for them until {until(order.held_until)}. Approve it before then.
        </p>
      </Card>
    );
  }
  return short ? <Draft key={order.version} {...props} /> : null;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5 rounded-xl bg-muted px-4 py-3.5" aria-label={title}>
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-0.5 leading-relaxed">{children}</div>
    </section>
  );
}

function Asked({ order, busy, act }: Props) {
  const offer = order.offer!;
  const answer = (said: "yes" | "wait" | "stop") => act((now) => answerOffer(now, said));
  return (
    <Card title="Waiting for the customer to answer">
      <p className="text-[0.8125rem] text-muted-foreground">
        Asked {when(offer.created_at)}.{" "}
        {order.held_until
          ? `These parts are kept for them until ${until(order.held_until)}.`
          : offer.lines.some((line) => line.qty > 0) &&
            "The parts are no longer kept for them. Ask again to keep them for another day."}
      </p>
      <p className="mt-2 rounded-lg bg-card px-3.5 py-2.5 whitespace-pre-line">{offer.body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !order.can_write}
          onClick={() =>
            act(async (now) => {
              const next = await askAgain(now);
              toast("Asked again");
              return next;
            })
          }
        >
          Ask again
        </Button>
        {offer.lines.some((line) => line.qty > 0) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => answer("yes")}>
            They said yes
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => answer("wait")}>
          They'll wait
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => answer("stop")}>
          Stop asking
        </Button>
      </div>
    </Card>
  );
}

function Draft({ order, parts, busy, act }: Props) {
  // Only what staff changed. The server fills in the rest from the stock.
  const [changes, setChanges] = useState<OfferLine[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<OfferDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        draftOffer(order, changes, note).then(
          (made) => {
            if (!current) return;
            setDraft(made);
            setError(null);
          },
          (problem) => {
            if (current) setError(problem instanceof Error ? problem.message : "Try again.");
          },
        ),
      note || changes.length ? 300 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [order, changes, note]);

  const change = (line: OfferLine) =>
    setChanges((now) => [...now.filter((old) => old.line_id !== line.line_id), line]);
  const short = order.lines.filter((line) => !line.stock_ok);

  return (
    <Card title="Not enough stock">
      {order.can_write && (
        <p>
          Ask the customer if what you have is okay. It is kept for them for 24 hours while they
          decide. Nothing is sent until you press Send.
        </p>
      )}
      <ul className="mt-3 divide-y rounded-lg bg-card px-3.5">
        {short.map((line) => {
          const offered = draft?.lines.find((item) => item.line_id === line.id);
          const partId = offered?.part_id ?? line.part_id!;
          return (
            <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <div className="mr-auto min-w-0">
                <PartPicker
                  parts={parts}
                  name={offered?.name ?? line.part_name}
                  disabled={busy}
                  onPick={(part) =>
                    change({
                      line_id: line.id,
                      part_id: part.id,
                      qty: Math.min(line.qty!, free(part)),
                    })
                  }
                />
                <p className="text-[0.8125rem] text-muted-foreground">
                  Asked for {line.qty}
                  {offered?.instead_of ? ` x ${offered.instead_of}` : `, ${inStock(line)}`}
                </p>
              </div>
              <label className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                Offer
                <input
                  key={`${partId}-${offered?.qty}`}
                  inputMode="numeric"
                  defaultValue={offered?.qty ?? ""}
                  disabled={busy}
                  aria-label={`Offer how many ${offered?.name ?? line.part_name}`}
                  onBlur={(event) => {
                    const qty = Number(event.target.value);
                    if (Number.isInteger(qty) && qty >= 0 && qty !== offered?.qty) {
                      change({ line_id: line.id, part_id: partId, qty });
                    }
                  }}
                  onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                  className="h-9 w-14 rounded-lg bg-muted text-center text-base text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
                />
              </label>
            </li>
          );
        })}
      </ul>
      <input
        value={note}
        maxLength={300}
        placeholder="Add a note, such as when more will come"
        aria-label="Note to add"
        onChange={(event) => setNote(event.target.value)}
        className="mt-2 h-10 w-full rounded-lg bg-card px-3.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      />
      {draft && !error && (
        <div className="mt-3">
          <h4 className="text-[0.8125rem] text-muted-foreground">Message</h4>
          <p className="mt-1 rounded-lg bg-sent px-3.5 py-2.5 whitespace-pre-line">{draft.body}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-destructive">
          {error}
        </p>
      )}
      {!order.can_write && (
        <p className="mt-3">{cannotWrite(order)} Ask them yourself, then change the parts below.</p>
      )}
      {order.can_write && (
        <Button
          className="mt-3 h-10 w-full sm:w-auto sm:px-5"
          disabled={busy || !draft || error !== null}
          onClick={() =>
            act(async (now) => {
              const next = await sendOffer(now, changes, note);
              toast("Sent to the customer");
              return next;
            })
          }
        >
          Send to customer
        </Button>
      )}
    </Card>
  );
}
