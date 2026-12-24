"use client";

import { cn } from "cn";
import { Minus, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { PartPhoto } from "@/components/PartPhoto";
import { Stock } from "@/components/Stock";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadParts, rupees, type Category, type Part } from "@/lib/api";

export const matches = (part: Part, search: string) => {
  const text = `${part.name} ${part.brand} ${part.sku}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};

export function SearchBox(props: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <label className={cn("relative block", props.className)}>
      <span className="sr-only">{props.label}</span>
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        ref={props.inputRef}
        type="search"
        value={props.value}
        placeholder={props.label}
        onChange={(event) => props.onChange(event.target.value)}
        className="h-10 w-full rounded-lg bg-muted pr-3 pl-9 pointer-coarse:h-11 text-base outline-none placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      />
    </label>
  );
}

export function CategoryChips(props: {
  value: Category | null;
  onChange: (value: Category | null) => void;
}) {
  return (
    <div className="flex gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none]">
      {CATEGORY_IDS.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={props.value === id}
          onClick={() => props.onChange(props.value === id ? null : id)}
          className={cn(
            "h-8 shrink-0 rounded-full px-3 pointer-coarse:h-10 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            props.value === id &&
              "bg-primary text-primary-foreground shadow-none hover:text-primary-foreground",
          )}
        >
          {CATEGORIES[id].label}
        </button>
      ))}
    </div>
  );
}

/** "Air Filter - Bajaj Pulsar 150" is a part and the bike it fits. */
const split = (part: Part) => {
  const at = part.name.indexOf(" - ");
  return at < 0
    ? { title: part.name, fits: part.brand }
    : { title: part.name.slice(0, at), fits: part.name.slice(at + 3) };
};

export function Catalogue(props: {
  /** How many of each part are in the message they are writing. */
  picked: Map<string, number>;
  onPick: (name: string, by: 1 | -1) => void;
}) {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | null>(null);

  const load = () => {
    setFailed(false);
    loadParts().then(setParts, () => setFailed(true));
  };
  useEffect(load, []);

  const shown = useMemo(() => {
    const found = (parts ?? []).filter(
      (part) => (!category || part.category === category) && matches(part, search),
    );
    // Among parts of one kind, those they can have now come first.
    return found.sort(
      (a, b) =>
        split(a).title.localeCompare(split(b).title) ||
        Number(!a.stock_qty) - Number(!b.stock_qty) ||
        a.name.localeCompare(b.name),
    );
  }, [parts, search, category]);
  const photos = useMemo(() => (parts ?? []).some((part) => part.image), [parts]);

  return (
    <section aria-label="Parts in this shop" className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b px-4 pb-3 short:space-y-2 short:pb-2">
        <SearchBox value={search} onChange={setSearch} label="Search by part or bike" />
        <CategoryChips value={category} onChange={setCategory} />
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {failed ? (
          <div role="alert" className="space-y-3 p-4">
            <p>The parts list didn't load.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !parts ? (
          <div role="status" aria-label="Loading parts" className="space-y-5 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex justify-between">
                <div className="space-y-2">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="h-3.5 w-12" />
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="space-y-3 p-4">
            <p>No part matches that.</p>
            <Button
              variant="outline"
              onClick={() => {
                setSearch("");
                setCategory(null);
              }}
            >
              Show all parts
            </Button>
          </div>
        ) : (
          <ul key={category ?? "all"} className="animate-rise divide-y px-4">
            {shown.map((part) => (
              <Row
                key={part.id}
                part={part}
                photo={photos}
                count={props.picked.get(part.name) ?? 0}
                onPick={props.onPick}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Row(props: {
  part: Part;
  photo: boolean;
  count: number;
  onPick: (name: string, by: 1 | -1) => void;
}) {
  const { part, count } = props;
  const { title, fits } = split(part);
  const out = part.stock_qty === 0;
  return (
    <li className="group relative flex items-center gap-3 py-3">
      {props.photo && (
        <PartPhoto part={part} className={cn("size-11", out && "opacity-50 grayscale")} />
      )}
      <div className="min-w-0 flex-1">
        <p className={cn("leading-snug font-medium", out && "text-muted-foreground")}>{title}</p>
        <p className="text-[0.8125rem] leading-snug text-muted-foreground">{fits}</p>
      </div>
      <div className="grid shrink-0 justify-items-end gap-0.5">
        <p className={cn("font-medium tabular-nums", out && "text-muted-foreground")}>
          {rupees(part.price_paise)}
        </p>
        <Stock qty={part.stock_qty} />
      </div>
      <div
        className={cn(
          "flex shrink-0 items-center rounded-full transition-colors duration-300",
          count > 0 && "bg-muted",
        )}
      >
        <div
          inert={!count}
          className={cn(
            "grid transition-[grid-template-columns,opacity] duration-300 ease-out",
            count ? "grid-cols-[1fr]" : "grid-cols-[0fr] opacity-0",
          )}
        >
          <div className="flex min-w-0 items-center overflow-hidden">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`One less ${part.name}`}
              className="rounded-full pointer-coarse:size-10"
              onClick={(event) => {
                // This button goes away with the last one, so the keyboard moves to the other.
                if (count === 1)
                  event.currentTarget
                    .closest("li")
                    ?.querySelector<HTMLButtonElement>("[data-add]")
                    ?.focus();
                props.onPick(part.name, -1);
              }}
            >
              <Minus aria-hidden="true" />
            </Button>
            <span
              key={count}
              className="min-w-5 animate-count text-center font-semibold tabular-nums"
            >
              {count || ""}
            </span>
          </div>
        </div>
        <Button
          data-add
          type="button"
          size="icon-sm"
          variant={count ? "ghost" : "outline"}
          aria-label={`Add ${part.name}`}
          className={cn(
            "rounded-full pointer-coarse:size-10",
            // Until it is picked, the whole row adds it.
            !count && "after:absolute after:inset-0",
          )}
          onClick={() => props.onPick(part.name, 1)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
