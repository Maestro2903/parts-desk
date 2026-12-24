"use client";

import { Glide } from "@/components/Glide";
import { cn } from "cn";
import { ArrowDown, ArrowUp, ChevronRight, Download, Plus, Upload, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { matches, SearchBox } from "@/components/Catalogue";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { TableLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { PartPhoto } from "@/components/PartPhoto";
import { BulkBar } from "@/components/shop/BulkBar";
import { download, ImportParts } from "@/components/shop/ImportParts";
import { PartForm } from "@/components/shop/PartForm";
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
import { rupees, updatePart, type Part } from "@/lib/api";

const SIZES = [10, 25, 50, 100];
type Level = "all" | "low" | "out" | "archived";
type SortBy = "name" | "category" | "stock_qty" | "price_paise";

const fits: Record<Level, (part: Part) => boolean> = {
  all: (part) => part.active,
  low: (part) => part.active && part.stock_qty <= part.min_stock,
  out: (part) => part.active && part.stock_qty === 0,
  archived: (part) => !part.active,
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
    level: (level && level in fits ? level : "all") as Level,
    category,
    by: sort.replace("-", "") as SortBy,
    up: !sort.startsWith("-"),
    size: SIZES.includes(size) ? size : 25,
    page: Math.max(1, Math.floor(Number(query.get("page"))) || 1),
    part: query.get("part"),
  };
}

function Stock() {
  const { parts, everyPart, partsFailed, reloadParts, setPart, can } = useApp();
  const edits = can("parts");
  const view = useView();
  const [typed, setTyped] = useState(view.search);
  const box = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const table = useRef<HTMLDivElement>(null);
  const { search, level, category, by, up, size } = view;

  // The address follows the box while someone types, never the other way round.
  useEffect(() => {
    if (document.activeElement !== box.current) setTyped(search);
  }, [search]);

  // Counts follow the search and category, so each tab says what it would show.
  const found = useMemo(
    () =>
      (everyPart ?? []).filter(
        (part) => (!category || part.category === category) && matches(part, search),
      ),
    [everyPart, search, category],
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
  // Only what is listed can be changed, so a filter never leaves hidden parts ticked.
  const chosen = shown.filter((part) => ticked.has(part.id)).map((part) => part.id);
  const allTicked = rows.length > 0 && rows.every((part) => ticked.has(part.id));
  const tick = (ids: string[], on: boolean) =>
    setTicked((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const levels: [Level, string][] = [
    ["all", "All"],
    ["low", "Running low"],
    ["out", "Out of stock"],
    ...(everyPart?.some(fits.archived) ? ([["archived", "Archived"]] as [Level, string][]) : []),
  ];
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
    <div className="relative flex h-full flex-col">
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
        {edits && (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImporting(true)}
              className="max-md:hidden"
            >
              <Upload aria-hidden="true" />
              Upload
            </Button>
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add a part
            </Button>
          </>
        )}
      </PageBar>

      <div className="flex shrink-0 flex-wrap items-center gap-2 min-h-14 border-b px-3 py-1.5 lg:px-4">
        <div
          role="group"
          aria-label="Stock level"
          className="relative flex rounded-lg bg-muted p-0.5 max-sm:w-full"
        >
          <Glide className="rounded-md bg-card shadow-control" />
          {levels.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={level === id}
              onClick={() => view.set({ level: id === "all" ? null : id })}
              className={cn(
                "relative h-8 rounded-md px-3 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:flex-1 max-sm:px-1.5",
                level === id && "text-foreground",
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
          inputRef={box}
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
          <TableLoading label="Loading parts" photo />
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
                <th
                  className={cn(
                    "sticky top-0 z-10 w-10 bg-card pl-3 shadow-[inset_0_-1px_0_var(--border)] max-sm:hidden",
                    !edits && "hidden",
                  )}
                >
                  <Tick
                    label="Tick every part on this page"
                    checked={allTicked}
                    some={!allTicked && rows.some((part) => ticked.has(part.id))}
                    onChange={(on) =>
                      tick(
                        rows.map((part) => part.id),
                        on,
                      )
                    }
                  />
                </th>
                <th
                  scope="col"
                  className="sticky top-0 z-10 w-9 bg-card pl-2 text-right sm:w-12 sm:px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]"
                >
                  No.
                </th>
                {heading("name", "Part")}
                {heading("category", "Category", "hidden md:table-cell")}
                <th
                  scope="col"
                  className="sticky top-0 z-10 hidden bg-card px-3 text-left text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)] xl:table-cell"
                >
                  Shelf
                </th>
                {heading("stock_qty", "In stock")}
                {heading("price_paise", "Price", "text-right")}
                <th className="sticky top-0 z-10 hidden w-10 bg-card shadow-[inset_0_-1px_0_var(--border)] sm:table-cell">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody
              key={`${level} ${category} ${by} ${up} ${page}`}
              className="animate-in duration-200 fade-in-0"
            >
              {rows.map((part, index) => {
                const { label } = CATEGORIES[part.category];
                return (
                  <tr
                    key={part.id}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("button, input, label")) return;
                      view.set({ part: part.id }, true);
                    }}
                    className={cn(
                      "group cursor-pointer [&>td]:border-b [&>td]:px-3 [&>td]:transition-colors hover:[&>td]:bg-muted/60",
                      (view.part === part.id || ticked.has(part.id)) && "[&>td]:bg-accent",
                    )}
                  >
                    <td className={cn("pr-0! max-sm:hidden", !edits && "hidden")}>
                      <Tick
                        label={`Tick ${part.name}`}
                        checked={ticked.has(part.id)}
                        onChange={(on) => tick([part.id], on)}
                      />
                    </td>
                    <td className="text-right text-muted-foreground tabular-nums max-sm:pr-0! max-sm:pl-2!">
                      {(page - 1) * size + index + 1}
                    </td>
                    <td className="h-14 py-2">
                      <button
                        type="button"
                        onClick={() => view.set({ part: part.id }, true)}
                        className="flex items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <PartPhoto part={part} className="size-10" />
                        <span className="min-w-0">
                          <span className="block leading-snug font-medium">{part.name}</span>
                          <span className="text-xs text-muted-foreground max-sm:hidden">
                            {part.sku}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden text-muted-foreground md:table-cell">{label}</td>
                    <td className="hidden text-muted-foreground xl:table-cell">{part.location}</td>
                    <td>
                      <span className="flex items-center gap-2">
                        {can("stock") ? (
                          <Cell
                            label={`Stock of ${part.name}`}
                            value={part.stock_qty}
                            shown={String(part.stock_qty)}
                            className="-ml-2"
                            onSave={(stock_qty) => save(part, { stock_qty })}
                          />
                        ) : (
                          <span className="tabular-nums">{part.stock_qty}</span>
                        )}
                        {Boolean(part.held) && (
                          <span className="text-[0.8125rem] whitespace-nowrap text-muted-foreground tabular-nums">
                            {part.held} kept
                          </span>
                        )}
                        <StockLevel
                          qty={part.stock_qty}
                          min={part.min_stock}
                          className="max-sm:h-5 max-sm:gap-1 max-sm:px-0 max-sm:shadow-none"
                        />
                      </span>
                    </td>
                    <td className="text-right">
                      {edits ? (
                        <Cell
                          label={`Price of ${part.name} in rupees`}
                          value={part.price_paise / 100}
                          shown={rupees(part.price_paise)}
                          decimals
                          className="-mr-2 text-right"
                          min={1}
                          onSave={(price) => save(part, { price_paise: Math.round(price * 100) })}
                        />
                      ) : (
                        <span className="tabular-nums">{rupees(part.price_paise)}</span>
                      )}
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
      {chosen.length > 0 && (
        <BulkBar
          ids={chosen}
          archived={level === "archived"}
          onClear={() => setTicked(new Set())}
          onDone={() => {
            setTicked(new Set());
            reloadParts();
          }}
        />
      )}
      <ImportParts
        open={importing}
        onClose={() => setImporting(false)}
        onSaved={(count) => {
          setImporting(false);
          reloadParts();
          toast.success(`${count} ${count === 1 ? "part" : "parts"} saved from the file`);
        }}
      />
      <PartForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(part) => {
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
  decimals?: boolean;
  min?: number;
  className?: string;
  onSave: (value: number) => Promise<void>;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byKey = useRef(false);
  if (text === null) {
    return (
      <button
        type="button"
        ref={(button) => {
          if (button && byKey.current) button.focus();
          byKey.current = false;
        }}
        aria-label={`${props.label}: ${props.shown}. Change`}
        onClick={() => setText(String(props.value))}
        className={cn(
          "h-8 min-w-8 rounded-md px-2 font-medium tabular-nums transition-shadow outline-none hover:bg-card hover:shadow-control focus-visible:ring-2 focus-visible:ring-ring",
          props.className,
        )}
      >
        <span key={props.shown} className="inline-block animate-count">
          {props.shown}
        </span>
      </button>
    );
  }
  const commit = async () => {
    const value = Number(text);
    if (text.trim() === "" || value === props.value) return setText(null);
    if (!Number.isFinite(value) || value < (props.min ?? 0)) {
      toast.error(`${text} can't be saved. Nothing was changed.`);
      return setText(null);
    }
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
        if (event.key !== "Enter" && event.key !== "Escape") return;
        byKey.current = true;
        if (event.key === "Enter") event.currentTarget.blur();
        else setText(null);
      }}
      className={cn(
        "h-8 w-20 rounded-md bg-card px-2 text-base font-medium tabular-nums ring-2 ring-ring outline-none sm:text-sm",
        props.className,
      )}
    />
  );
}

function Tick(props: {
  label: string;
  checked: boolean;
  some?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="-m-2 grid size-8 cursor-pointer place-items-center">
      <input
        type="checkbox"
        aria-label={props.label}
        checked={props.checked}
        ref={(box) => {
          if (box) box.indeterminate = props.some ?? false;
        }}
        onChange={(event) => props.onChange(event.target.checked)}
        className="size-4 cursor-pointer accent-primary"
      />
    </label>
  );
}
