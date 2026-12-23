"use client";

import { cn } from "cn";
import { Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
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
        className="h-10 w-full rounded-lg bg-muted pr-3 pl-9 text-base outline-none placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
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
            "h-8 shrink-0 rounded-full px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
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

export function Catalogue({ onPick }: { onPick: (name: string) => void }) {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | null>(null);

  const load = () => {
    setFailed(false);
    loadParts().then(setParts, () => setFailed(true));
  };
  useEffect(load, []);

  const shown = useMemo(
    () =>
      (parts ?? []).filter(
        (part) => (!category || part.category === category) && matches(part, search),
      ),
    [parts, search, category],
  );

  return (
    <section aria-label="Parts in this shop" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-3 border-b px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">Parts in this shop</h2>
          {parts && (
            <p className="text-[0.8125rem] text-muted-foreground tabular-nums">
              {shown.length} parts
            </p>
          )}
        </div>
        <SearchBox value={search} onChange={setSearch} label="Search by part or bike" />
        <CategoryChips value={category} onChange={setCategory} />
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {failed ? (
          <div role="alert" className="space-y-3 p-4">
            <p>The parts list didn't load.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !parts ? (
          <div role="status" aria-label="Loading parts" className="space-y-3 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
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
          <ul className="py-1.5">
            {shown.map((part) => {
              const Icon = CATEGORIES[part.category].icon;
              return (
                <li key={part.id} className="px-1.5">
                  <button
                    type="button"
                    onClick={() => onPick(part.name)}
                    className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground group-hover:bg-card">
                      <Icon
                        className="size-4.5 group-hover:hidden"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <Plus
                        className="hidden size-4.5 text-foreground group-hover:block"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate leading-snug font-medium" title={part.name}>
                        {part.name}
                      </span>
                      <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                        {part.stock_qty ? `${part.stock_qty} in stock` : "Out of stock"}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{rupees(part.price_paise)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
