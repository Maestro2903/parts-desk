"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CategoryChips, matches, SearchBox } from "@/components/Catalogue";
import { CATEGORIES } from "@/components/categories";
import { useShop } from "@/components/shop/ShopShell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { rupees, updatePart, type Category, type Part } from "@/lib/api";

const LOW = 3;
type Sort = { by: "name" | "stock_qty" | "price_paise"; up: boolean };

export function StockPage() {
  return (
    <Suspense>
      <Stock />
    </Suspense>
  );
}

function Stock() {
  const { parts, setPart, scope, signIn } = useShop();
  const query = useSearchParams();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | null>(null);
  const [low, setLow] = useState(false);
  const [sort, setSort] = useState<Sort>({ by: "name", up: true });
  const staff = scope === "shop";

  useEffect(() => {
    setSearch(query.get("part") ?? "");
    setLow(query.get("low") === "1");
    setCategory(null);
  }, [query]);

  const shown = useMemo(() => {
    const way = sort.up ? 1 : -1;
    return (parts ?? [])
      .filter(
        (part) =>
          (!category || part.category === category) &&
          (!low || part.stock_qty <= LOW) &&
          matches(part, search),
      )
      .sort(
        (a, b) =>
          way * (sort.by === "name" ? a.name.localeCompare(b.name) : a[sort.by] - b[sort.by]),
      );
  }, [parts, search, category, low, sort]);

  const save = async (part: Part, change: { stock_qty?: number; price_paise?: number }) => {
    const back =
      change.stock_qty !== undefined
        ? { stock_qty: part.stock_qty }
        : { price_paise: part.price_paise };
    try {
      setPart(await updatePart(part.id, change));
      toast.success(`${part.name} saved`, {
        action: {
          label: "Undo",
          onClick: () =>
            updatePart(part.id, back).then(setPart, () => toast.error("Couldn't undo that.")),
        },
      });
      return true;
    } catch (problem) {
      toast.error(problem instanceof Error ? problem.message : "Not saved. Try again.");
      return false;
    }
  };

  const heading = (by: Sort["by"], label: string, right?: boolean) => {
    const on = sort.by === by;
    const Arrow = sort.up ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={on ? (sort.up ? "ascending" : "descending") : "none"}
        className={cn(
          "sticky top-0 z-10 h-10 bg-card px-3 font-medium shadow-[inset_0_-1px_0_var(--border)]",
          right ? "text-right" : "text-left",
        )}
      >
        <button
          type="button"
          onClick={() => setSort({ by, up: on ? !sort.up : true })}
          className={cn(
            "inline-flex items-center gap-1 rounded text-[0.8125rem] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            on && "text-foreground",
          )}
        >
          {label}
          {on && <Arrow className="size-3.5" aria-hidden="true" />}
        </button>
      </th>
    );
  };

  return (
    <main className="flex h-full flex-col">
      <div className="shrink-0 space-y-4 px-4 pt-5 pb-3 sm:px-7 sm:pt-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl leading-tight font-semibold">Stock</h1>
            <p className="mt-1 text-muted-foreground">
              {staff
                ? "Click a price or count to change it. New orders use it straight away."
                : "Staff can change prices and counts here."}
            </p>
          </div>
          {!staff && (
            <Button variant="outline" onClick={signIn}>
              Sign in to edit
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Search by part, bike or number"
            className="w-full sm:w-72"
          />
          <Button
            variant={low ? "default" : "outline"}
            aria-pressed={low}
            onClick={() => setLow(!low)}
            className="h-9"
          >
            Running low
          </Button>
        </div>
        <CategoryChips value={category} onChange={setCategory} />
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto border-t sm:px-4">
        {!parts ? (
          <div role="status" aria-label="Loading parts" className="space-y-2 p-4">
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="space-y-3 p-4">
            <p className="font-medium">No part matches that.</p>
            <Button
              variant="outline"
              onClick={() => {
                setSearch("");
                setCategory(null);
                setLow(false);
              }}
            >
              Show all parts
            </Button>
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                {heading("name", "Part")}
                <th
                  scope="col"
                  className="sticky top-0 z-10 hidden h-10 bg-card px-3 text-left text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)] md:table-cell"
                >
                  Number
                </th>
                {heading("stock_qty", "Stock", true)}
                {heading("price_paise", "Price", true)}
              </tr>
            </thead>
            <tbody>
              {shown.map((part) => {
                const Icon = CATEGORIES[part.category].icon;
                return (
                  <tr
                    key={part.id}
                    className="group [&>td]:border-b [&>td]:px-3 hover:[&>td]:bg-muted/50"
                  >
                    <td className="h-12">
                      <span className="flex items-center gap-3">
                        <Icon
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span className="leading-snug font-medium">{part.name}</span>
                      </span>
                    </td>
                    <td className="hidden text-[0.8125rem] text-muted-foreground md:table-cell">
                      {part.sku}
                    </td>
                    <td className="text-right">
                      <Cell
                        key={part.stock_qty}
                        label={`Stock of ${part.name}`}
                        value={part.stock_qty}
                        shown={part.stock_qty ? String(part.stock_qty) : "Out"}
                        editable={staff}
                        tone={
                          part.stock_qty === 0
                            ? "text-destructive font-medium"
                            : part.stock_qty <= LOW
                              ? "text-look font-medium"
                              : ""
                        }
                        onSave={(stock_qty) => save(part, { stock_qty })}
                      />
                    </td>
                    <td className="text-right">
                      <Cell
                        key={part.price_paise}
                        label={`Price of ${part.name} in rupees`}
                        value={part.price_paise / 100}
                        shown={rupees(part.price_paise)}
                        editable={staff}
                        decimals
                        onSave={(price) => save(part, { price_paise: Math.round(price * 100) })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}

/** A number that turns into a box when clicked. Enter or leaving saves, Escape cancels. */
function Cell(props: {
  label: string;
  value: number;
  shown: string;
  editable: boolean;
  decimals?: boolean;
  tone?: string;
  onSave: (value: number) => Promise<boolean>;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!props.editable) return <span className={cn("tabular-nums", props.tone)}>{props.shown}</span>;
  if (text === null) {
    return (
      <button
        type="button"
        aria-label={`${props.label}: ${props.shown}. Change`}
        onClick={() => setText(String(props.value))}
        className={cn(
          "-mr-2 h-8 min-w-16 rounded-md px-2 text-right tabular-nums transition-shadow outline-none hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring",
          props.tone,
        )}
      >
        {props.shown}
      </button>
    );
  }
  const commit = async () => {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value) || value === props.value)
      return setText(null);
    setBusy(true);
    await props.onSave(value);
    setBusy(false);
    setText(null);
  };
  return (
    <input
      autoFocus
      inputMode={props.decimals ? "decimal" : "numeric"}
      aria-label={props.label}
      value={text}
      disabled={busy}
      onFocus={(event) => event.target.select()}
      onChange={(event) =>
        setText(event.target.value.replace(props.decimals ? /[^\d.]/g : /\D/g, "").slice(0, 9))
      }
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setText(null);
      }}
      className="-mr-2 h-8 w-20 rounded-md bg-card px-2 text-right text-base tabular-nums ring-2 ring-ring outline-none sm:text-sm"
    />
  );
}
