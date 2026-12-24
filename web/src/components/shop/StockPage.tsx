"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp, ChevronRight, Download, Plus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { matches, SearchBox } from "@/components/Catalogue";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { AddPart } from "@/components/shop/AddPart";
import { PartSheet } from "@/components/shop/PartSheet";
import { StockLevel } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { rupees, updatePart, type Part } from "@/lib/api";

const LOW = 3;
const SIZES = [10, 25, 50, 100];
type Level = "all" | "low" | "out";
type SortBy = "name" | "category" | "stock_qty" | "price_paise";

const fits: Record<Level, (part: Part) => boolean> = {
  all: () => true,
  low: (part) => part.stock_qty > 0 && part.stock_qty <= LOW,
  out: (part) => part.stock_qty === 0,
};

export function StockPage() {
  return (
    <Suspense>
      <Stock />
    </Suspense>
  );
}

/** Filters, sorting and the page live in the address, so a view can be shared or reloaded. */
function useView() {
  const query = useSearchParams();
  const set = (change: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(location.search);
    if (!keepPage) next.delete("page");
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    history.replaceState(null, "", `/shop/stock${next.size ? `?${next}` : ""}`);
  };
  const level = query.get("level");
  const category = CATEGORY_IDS.find((id) => id === query.get("category")) ?? null;
  const size = Number(query.get("size"));
  const sort = query.get("sort") ?? "name";
  return {
    set,
    search: query.get("q") ?? "",
    level: (level === "low" || level === "out" ? level : "all") as Level,
    category,
    by: sort.replace("-", "") as SortBy,
    up: !sort.startsWith("-"),
    size: SIZES.includes(size) ? size : 25,
    page: Math.max(1, Math.floor(Number(query.get("page"))) || 1),
    part: query.get("part"),
  };
}

/** A spreadsheet reads a cell starting with = or + as a formula, so those are made plain text. */
const cell = (value: string | number) => {
  const text = String(value);
  return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

const download = (parts: Part[]) => {
  const rows = [
    ["Number", "Part", "Brand", "Category", "In stock", "Price (rupees)"],
    ...parts.map((part) => [
      part.sku,
      part.name,
      part.brand,
      CATEGORIES[part.category].label,
      part.stock_qty,
      part.price_paise / 100,
    ]),
  ];
  const file = new Blob(["\ufeff", rows.map((row) => row.map(cell).join(",")).join("\r\n")], {
    type: "text/csv",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "parts-desk-stock.csv";
  link.click();
  URL.revokeObjectURL(link.href);
};

function Stock() {
  const { parts, partsFailed, reloadParts, setPart, signedIn, account } = useApp();
  const view = useView();
  const [typed, setTyped] = useState(view.search);
  const [adding, setAdding] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const { search, level, category, by, up, size } = view;

  useEffect(() => setTyped(search), [search]);

  // Counts follow the search and category, so each tab says what it would show.
  const found = useMemo(
    () =>
      (parts ?? []).filter(
        (part) => (!category || part.category === category) && matches(part, search),
      ),
    [parts, search, category],
  );
  const shown = useMemo(() => {
    const way = up ? 1 : -1;
    return found.filter(fits[level]).sort((a, b) => {
      const order =
        by === "stock_qty" || by === "price_paise"
          ? a[by] - b[by]
          : by === "category"
            ? CATEGORIES[a.category].label.localeCompare(CATEGORIES[b.category].label)
            : 0;
      return way * order || (by === "name" ? way : 1) * a.name.localeCompare(b.name);
    });
  }, [found, level, by, up]);
  const page = Math.min(view.page, Math.max(1, Math.ceil(shown.length / size)));
  const rows = shown.slice((page - 1) * size, page * size);
  const filtered = Boolean(search || category || level !== "all");
  const worth = (parts ?? []).reduce((sum, part) => sum + part.stock_qty * part.price_paise, 0);

  const turn = (to: number) => {
    view.set({ page: to > 1 ? String(to) : null }, true);
    table.current?.scrollTo({ top: 0 });
  };
  const clear = () => view.set({ q: null, category: null, level: null });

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
    } catch (problem) {
      toast.error(problem instanceof Error ? problem.message : "Not saved. Try again.");
    }
  };

  const heading = (id: SortBy, label: string, className?: string) => {
    const on = by === id;
    const Arrow = up ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={on ? (up ? "ascending" : "descending") : "none"}
        className={cn(
          "sticky top-0 z-10 h-10 bg-card px-3 text-left font-medium shadow-[inset_0_-1px_0_var(--border)]",
          className,
        )}
      >
        <button
          type="button"
          onClick={() => view.set({ sort: on && up ? `-${id}` : id === "name" ? null : id })}
          className={cn(
            "-mx-1.5 inline-flex h-7 items-center whitespace-nowrap gap-1 rounded-md px-1.5 text-[0.8125rem] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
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
    <div className="flex h-full flex-col">
      <PageBar
        title="Stock"
        note={parts ? `${parts.length} parts, worth ${rupees(worth)} at today's prices` : undefined}
      >
        <Button
          variant="outline"
          size="sm"
          disabled={!shown.length}
          onClick={() => download(shown)}
          className="max-sm:hidden"
        >
          <Download aria-hidden="true" />
          Download
        </Button>
        {signedIn ? (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            Add a part
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={account}>
            Sign in to edit
          </Button>
        )}
      </PageBar>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2.5 lg:px-4">
        <div
          role="group"
          aria-label="Stock level"
          className="flex rounded-lg bg-muted p-0.5 max-sm:w-full"
        >
          {(
            [
              ["all", "All"],
              ["low", "Running low"],
              ["out", "Out of stock"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={level === id}
              onClick={() => view.set({ level: id === "all" ? null : id })}
              className={cn(
                "h-8 rounded-md px-3 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:flex-1 max-sm:px-1.5",
                level === id && "bg-card text-foreground shadow-control",
              )}
            >
              {label}
              {parts && (
                <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                  {found.filter(fits[id]).length}
                </span>
              )}
            </button>
          ))}
        </div>
        <SearchBox
          value={typed}
          onChange={(text) => {
            setTyped(text);
            view.set({ q: text || null });
          }}
          label="Search by part, bike or number"
          className="min-w-40 flex-1 sm:max-w-72"
        />
        <Select
          value={category ?? "every"}
          onValueChange={(value) => view.set({ category: value === "every" ? null : value })}
        >
          <SelectTrigger aria-label="Category" className="w-36 sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="every">Every category</SelectItem>
            {CATEGORY_IDS.map((id) => (
              <SelectItem key={id} value={id}>
                {CATEGORIES[id].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clear} className="text-muted-foreground">
            <X aria-hidden="true" />
            Clear
          </Button>
        )}
      </div>

      <div ref={table} className="scrollbar-thin min-h-0 flex-1 overflow-auto lg:px-1">
        {partsFailed && !parts ? (
          <div role="alert" className="space-y-3 p-5">
            <p>The parts list didn't load.</p>
            <Button variant="outline" onClick={reloadParts}>
              Try again
            </Button>
          </div>
        ) : !parts ? (
          <div role="status" aria-label="Loading parts" className="space-y-2 p-4">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="font-medium">
              {search
                ? `Nothing matches "${search}".`
                : level === "out"
                  ? "Nothing is out of stock."
                  : "Nothing to show here."}
            </p>
            {filtered && (
              <Button variant="outline" onClick={clear}>
                Show all parts
              </Button>
            )}
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                {heading("name", "Part")}
                {heading("category", "Category", "hidden md:table-cell")}
                {heading("stock_qty", "In stock")}
                {heading("price_paise", "Price", "text-right")}
                <th className="sticky top-0 z-10 hidden w-10 bg-card shadow-[inset_0_-1px_0_var(--border)] sm:table-cell">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((part) => {
                const { icon: Icon, label } = CATEGORIES[part.category];
                return (
                  <tr
                    key={part.id}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("button, input")) return;
                      view.set({ part: part.id }, true);
                    }}
                    className={cn(
                      "group cursor-pointer [&>td]:border-b [&>td]:px-3 [&>td]:transition-colors hover:[&>td]:bg-muted/60",
                      view.part === part.id && "[&>td]:bg-accent",
                    )}
                  >
                    <td className="h-14">
                      <button
                        type="button"
                        onClick={() => view.set({ part: part.id }, true)}
                        className="flex items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground max-sm:hidden">
                          <Icon className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block leading-snug font-medium">{part.name}</span>
                          <span className="text-xs text-muted-foreground">{part.sku}</span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden text-muted-foreground md:table-cell">{label}</td>
                    <td>
                      <span className="flex items-center gap-2">
                        <Cell
                          key={part.stock_qty}
                          label={`Stock of ${part.name}`}
                          value={part.stock_qty}
                          shown={String(part.stock_qty)}
                          editable={signedIn}
                          className="-ml-2"
                          onSave={(stock_qty) => save(part, { stock_qty })}
                        />
                        <StockLevel qty={part.stock_qty} className="max-sm:hidden" />
                      </span>
                    </td>
                    <td className="text-right">
                      <Cell
                        key={part.price_paise}
                        label={`Price of ${part.name} in rupees`}
                        value={part.price_paise / 100}
                        shown={rupees(part.price_paise)}
                        editable={signedIn}
                        decimals
                        className="-mr-2 text-right"
                        onSave={(price) => save(part, { price_paise: Math.round(price * 100) })}
                      />
                    </td>
                    <td className="hidden sm:table-cell">
                      <ChevronRight
                        className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden="true"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {shown.length > 0 && (
        <Pager
          what="parts"
          page={page}
          size={size}
          total={shown.length}
          onPage={turn}
          sizes={SIZES}
          onSize={(next) => view.set({ size: next === 25 ? null : String(next) })}
        />
      )}

      <PartSheet id={view.part} onClose={() => view.set({ part: null }, true)} />
      <AddPart
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(part) => {
          setAdding(false);
          reloadParts();
          toast.success(`${part.name} added`);
          view.set({ q: null, category: null, level: null, part: part.id });
        }}
      />
    </div>
  );
}

/** A number that turns into a box when clicked. Enter or leaving saves, Escape cancels. */
function Cell(props: {
  label: string;
  value: number;
  shown: string;
  editable: boolean;
  decimals?: boolean;
  className?: string;
  onSave: (value: number) => Promise<void>;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!props.editable) return <span className="font-medium tabular-nums">{props.shown}</span>;
  if (text === null) {
    return (
      <button
        type="button"
        aria-label={`${props.label}: ${props.shown}. Change`}
        onClick={() => setText(String(props.value))}
        className={cn(
          "h-8 min-w-8 rounded-md px-2 font-medium tabular-nums transition-shadow outline-none hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring",
          props.className,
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
      className={cn(
        "h-8 w-20 rounded-md bg-card px-2 text-base font-medium tabular-nums ring-2 ring-ring outline-none sm:text-sm",
        props.className,
      )}
    />
  );
}
