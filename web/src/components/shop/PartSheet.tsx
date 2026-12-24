import { cn } from "cn";
import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { CATEGORIES } from "@/components/categories";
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
  removePartName,
  rupees,
  updatePart,
  when,
  type PartDetail,
} from "@/lib/api";

export const field =
  "h-10 w-full rounded-lg bg-muted px-3 text-base font-normal tabular-nums outline-none placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";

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
  const [stock, setStock] = useState(String(part.stock_qty));
  const [price, setPrice] = useState(String(part.price_paise / 100));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const change = {
    ...(stock !== "" && Number(stock) !== part.stock_qty && { stock_qty: Number(stock) }),
    ...(Number(price) > 0 &&
      Math.round(Number(price) * 100) !== part.price_paise && {
        price_paise: Math.round(Number(price) * 100),
      }),
  };
  const dirty = Object.keys(change).length > 0;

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
        <dl className="grid grid-cols-3 divide-x border-b">
          {[
            ["In stock", part.stock_qty, <StockLevel key="level" qty={part.stock_qty} />],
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
          <form
            id="part-form"
            className="border-b p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!dirty) return;
              void run(async () => {
                setPart(await updatePart(part.id, change));
                toast.success(`${part.name} saved`);
                props.reload();
              });
            }}
          >
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 font-medium">
                Count in stock
                <input
                  inputMode="numeric"
                  value={stock}
                  onChange={(event) => setStock(event.target.value.replace(/\D/g, "").slice(0, 5))}
                  className={field}
                />
              </label>
              <label className="grid gap-1.5 font-medium">
                Price in rupees
                <input
                  inputMode="decimal"
                  value={price}
                  onChange={(event) =>
                    setPrice(event.target.value.replace(/[^\d.]/g, "").slice(0, 9))
                  }
                  className={field}
                />
              </label>
            </div>
            <div className="mt-3 flex items-center gap-1.5">
              <span className="mr-1 text-[0.8125rem] text-muted-foreground">New delivery:</span>
              {[5, 10, 25].map((more) => (
                <Button
                  key={more}
                  size="sm"
                  variant="outline"
                  onClick={() => setStock(String((Number(stock) || 0) + more))}
                  type="button"
                >
                  +{more}
                </Button>
              ))}
            </div>
          </form>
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
          <Section title="Changes">
            {changes.length === 0 ? (
              <p className="text-muted-foreground">Nobody has changed the price or count yet.</p>
            ) : (
              <ul className="space-y-3">
                {changes.map((item) => (
                  <li key={item.id}>
                    <p className="font-medium tabular-nums">
                      {item.field === "added"
                        ? "Added to the list"
                        : item.field === "stock_qty"
                          ? `Count ${item.old_value} to ${item.new_value}`
                          : `Price ${rupees(item.old_value ?? 0)} to ${rupees(item.new_value)}`}
                    </p>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {item.actor}, {when(item.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
      </div>
      {signedIn && (
        <div
          className={cn("flex shrink-0 justify-end gap-2 border-t px-5 py-3", !dirty && "hidden")}
        >
          <Button
            variant="outline"
            onClick={() => {
              setStock(String(part.stock_qty));
              setPrice(String(part.price_paise / 100));
            }}
          >
            Discard
          </Button>
          <Button type="submit" form="part-form" disabled={busy}>
            {busy ? "Saving" : "Save changes"}
          </Button>
        </div>
      )}
    </>
  );
}

function Section(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b p-5 last:border-0">
      <h3 className="mb-1.5 font-semibold">{props.title}</h3>
      {props.children}
    </section>
  );
}
