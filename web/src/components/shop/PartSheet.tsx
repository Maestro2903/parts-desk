import { Archive, ArchiveRestore, Pencil, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { CATEGORIES } from "@/components/categories";
import { shrink } from "@/components/PartPhoto";
import { field, PartForm } from "@/components/shop/PartForm";
import { PhotoField } from "@/components/shop/PhotoField";
import { StockMove } from "@/components/shop/StockMove";
import { Status, StockLevel } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addPartName,
  loadPart,
  photoUrl,
  removePhoto,
  savePhoto,
  removePartName,
  rupees,
  updatePart,
  when,
  type Part,
  type PartDetail,
} from "@/lib/api";

/** Everything about one part, in a drawer, so the list behind it keeps its place. */
export function PartSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [detail, setDetail] = useState<PartDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setError(null);
    loadPart(id).then(setDetail, (problem: Error) => setError(problem.message));
  }, [id]);
  useEffect(load, [load]);
  // The old part stays while the drawer slides away, but never shows under another part.
  const current = detail && (!id || detail.part.id === id) ? detail : null;

  return (
    <Sheet open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 border-0 p-0 shadow-flyout sm:max-w-md lg:top-2 lg:right-2 lg:bottom-2 lg:h-auto lg:rounded-xl">
        <SheetHeader className="border-b px-5 py-4 pr-12">
          <SheetTitle className="text-lg leading-snug">{current?.part.name ?? "Part"}</SheetTitle>
          <SheetDescription>
            {current
              ? `${CATEGORIES[current.part.category].label}, ${current.part.brand}, ${current.part.sku}`
              : "Loading"}
          </SheetDescription>
        </SheetHeader>
        {error ? (
          <div role="alert" className="space-y-3 p-5">
            <p>{error}</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : current ? (
          <Body key={current.part.id} detail={current} setDetail={setDetail} reload={load} />
        ) : (
          <div role="status" aria-label="Loading the part" className="space-y-5 p-5">
            <Skeleton className="h-20" />
            <Skeleton className="h-32" />
            <Skeleton className="h-40" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Body(props: {
  detail: PartDetail;
  setDetail: (detail: PartDetail) => void;
  reload: () => void;
}) {
  const { part, fits, names, sold_30d, orders, changes } = props.detail;
  const { signedIn, setPart } = useApp();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const saved = (next: Part) => {
    setPart(next);
    props.reload();
  };
  const margin = part.cost_paise == null ? null : part.price_paise - part.cost_paise;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (problem) {
      toast.error(problem instanceof Error ? problem.message : "Not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {!part.active && (
          <p className="border-b bg-muted px-5 py-3">Archived. Customers can't see or order it.</p>
        )}
        {signedIn ? (
          <div className="border-b p-5">
            <PhotoField
              src={part.image && photoUrl(part, false)}
              alt={`Photo of ${part.name}`}
              busy={busy}
              onRemove={() => void run(async () => saved(await removePhoto(part.id)))}
              onPick={(file) =>
                void run(async () => {
                  saved(await savePhoto(part.id, await shrink(file)));
                  toast.success("Photo saved");
                })
              }
            />
          </div>
        ) : (
          part.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl(part, false)}
              alt={`Photo of ${part.name}`}
              className="h-52 w-full border-b bg-muted object-contain"
            />
          )
        )}
        <dl className="grid grid-cols-3 divide-x border-b">
          {[
            [
              "In stock",
              part.stock_qty,
              <StockLevel key="level" qty={part.stock_qty} min={part.min_stock} />,
            ],
            ["Price", rupees(part.price_paise), null],
            ["Sold, 30 days", sold_30d, null],
          ].map(([label, value, extra]) => (
            <div key={String(label)} className="px-5 py-3.5">
              <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 flex items-center gap-2 text-lg font-semibold">
                {value}
                {extra}
              </dd>
            </div>
          ))}
        </dl>

        {signedIn && (
          <Section title="Change the stock">
            <StockMove part={part} onSaved={saved} />
          </Section>
        )}

        {signedIn && (
          <Section title="Details">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 tabular-nums">
              {[
                ["Shelf", part.location || "Not set"],
                [
                  "Cost",
                  part.cost_paise == null || margin === null
                    ? "Not set"
                    : `${rupees(part.cost_paise)}, so ${rupees(Math.abs(margin))} ${margin < 0 ? "lost" : "earned"} on each`,
                ],
                ["Low at", `${part.min_stock} or fewer`],
                ["Sold by the", part.unit],
                ...(part.notes ? [["Notes", part.notes]] : []),
              ].map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="wrap-anywhere whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        <Section title="Names customers use">
          <p className="text-[0.8125rem] text-muted-foreground">
            Orders are matched to these words, in any language.
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {names.map((item) => (
              <li
                key={item.id}
                className="flex h-7 items-center gap-1 rounded-md bg-muted px-2.5 text-[0.8125rem]"
              >
                <span lang={item.language}>{item.alias}</span>
                {signedIn && names.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove ${item.alias}`}
                    onClick={() =>
                      void run(async () => props.setDetail(await removePartName(part.id, item.id)))
                    }
                    className="-mr-1 grid size-5 place-items-center rounded text-muted-foreground outline-none hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {signedIn && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  props.setDetail(await addPartName(part.id, name));
                  setName("");
                });
              }}
            >
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                minLength={2}
                maxLength={60}
                required
                aria-label="Another name customers use"
                placeholder="Add another name"
                className={field}
              />
              <Button
                type="submit"
                variant="outline"
                disabled={busy || name.trim().length < 2}
                className="h-10"
              >
                <Plus aria-hidden="true" />
                Add
              </Button>
            </form>
          )}
        </Section>

        <Section title="Fits">
          <p className="text-muted-foreground">{fits.length ? fits.join(", ") : "Any bike"}</p>
        </Section>

        <Section title="Latest orders">
          {orders.length === 0 ? (
            <p className="text-muted-foreground">
              {signedIn ? "Nobody has ordered this yet." : "You haven't ordered this yet."}
            </p>
          ) : (
            <ul className="-mx-2">
              {orders.map((order) => (
                <li key={order.id}>
                  <Link
                    href={`/shop?order=${order.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{order.customer_name}</span>
                      <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                        Order {order.order_no}, {when(order.created_at)}
                      </span>
                    </span>
                    <span className="tabular-nums">{order.qty ?? "?"} pcs</span>
                    <Status status={order.status} plain />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {signedIn && (
          <Section title="History">
            {changes.length === 0 ? (
              <p className="text-muted-foreground">Nothing has changed yet.</p>
            ) : (
              <ul className="space-y-3">
                {changes.map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-medium wrap-anywhere">
                        {item.order_id ? (
                          <Link
                            href={`/shop?order=${item.order_id}`}
                            className="rounded outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {told(item)}
                          </Link>
                        ) : (
                          told(item)
                        )}
                      </p>
                      <p className="text-[0.8125rem] text-muted-foreground">
                        {item.actor}, {when(item.created_at)}
                        {item.field === "stock_qty" && item.note && `. ${item.note}`}
                      </p>
                    </div>
                    {item.field === "stock_qty" && (
                      <p className="shrink-0 text-right whitespace-nowrap tabular-nums">
                        <span className="font-medium">
                          {signed((item.new_value ?? 0) - (item.old_value ?? 0))}
                        </span>
                        <span className="ml-2 text-muted-foreground">{item.new_value} left</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
      </div>
      {signedIn && (
        <div className="flex shrink-0 justify-between gap-2 border-t px-5 py-3">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                saved(await updatePart(part.id, { active: !part.active }));
                toast.success(part.active ? `${part.name} archived` : `${part.name} is back`);
              })
            }
            className="-ml-3 text-muted-foreground"
          >
            {part.active ? <Archive aria-hidden="true" /> : <ArchiveRestore aria-hidden="true" />}
            {part.active ? "Archive" : "Put back in the shop"}
          </Button>
          <Button onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" />
            Edit part
          </Button>
        </div>
      )}
      <PartForm
        open={editing}
        editing={props.detail}
        onClose={() => setEditing(false)}
        onSaved={(next) => {
          setEditing(false);
          saved(next);
          toast.success(`${next.name} saved`);
        }}
      />
    </>
  );
}

const signed = (change: number) => (change > 0 ? `+${change}` : String(change));

const MOVES: Record<string, string> = {
  delivery: "New delivery",
  returned: "Customer returned",
  damaged: "Damaged",
  lost: "Lost or missing",
  count: "Counted",
  import: "Spreadsheet",
  refill: "Demo refill",
};

const told = (item: PartDetail["changes"][number]) => {
  const from = (value: number | null) => (value === null ? "not set" : rupees(value));
  switch (item.field) {
    case "stock_qty":
      if (item.order_no) {
        return item.reason === "sold"
          ? `Sold in order ${item.order_no}`
          : `Order ${item.order_no} cancelled`;
      }
      return MOVES[item.reason ?? "count"] ?? "Counted";
    case "price_paise":
      return `Price ${from(item.old_value)} to ${from(item.new_value)}`;
    case "cost_paise":
      return `Cost ${from(item.old_value)} to ${from(item.new_value)}`;
    case "added":
      return "Added to the list";
    case "archived":
      return "Archived";
    case "restored":
      return "Put back in the shop";
    case "details":
      return `Changed: ${item.note}`;
  }
};

function Section(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b p-5 last:border-0">
      <h3 className="mb-1.5 font-semibold">{props.title}</h3>
      {props.children}
    </section>
  );
}
