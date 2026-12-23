import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadParts, rupees, type Category, type Part } from "@/lib/api";

export function PartsList({ onPick }: { onPick: (name: string) => void }) {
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
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (parts ?? []).filter((part) => {
      if (category && part.category !== category) return false;
      const text = `${part.name} ${part.brand} ${part.sku}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [parts, search, category]);

  return (
    <section aria-label="Parts in this shop" className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="border-b px-5 pt-4 pb-3">
        <h2 className="text-lg font-bold">Parts in this shop</h2>
        <p className="text-sm text-muted-foreground">
          All made up. Tap one to add it to your message.
        </p>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search parts"
          placeholder="Search by part or bike"
          className="mt-3 h-10 w-full rounded-md border border-input bg-background/40 px-3 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <div className="-mx-5 mt-2.5 flex gap-1.5 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none]">
          {CATEGORY_IDS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              onClick={() => setCategory(category === id ? null : id)}
              className={cn(
                "h-8 shrink-0 rounded-full border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                category === id &&
                  "border-primary bg-primary text-primary-foreground hover:bg-primary",
              )}
            >
              {CATEGORIES[id].label}
            </button>
          ))}
        </div>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {failed ? (
          <div className="space-y-3 p-5">
            <p>The parts list didn't load.</p>
            <Button variant="outline" onClick={load}>
              Load again
            </Button>
          </div>
        ) : !parts ? (
          <div className="space-y-4 p-5" aria-label="Loading parts" role="status">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="p-5">
            No part matches{search ? ` "${search}"` : ""}. Try another search or category.
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map((part) => {
              const Icon = CATEGORIES[part.category].icon;
              return (
                <li key={part.id}>
                  <button
                    type="button"
                    onClick={() => onPick(part.name)}
                    className="flex w-full items-center gap-3 px-5 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <Icon
                      className="size-5 shrink-0 text-muted-foreground"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug">{part.name}</span>
                      <span className="text-sm text-muted-foreground">
                        {part.brand},{" "}
                        {part.stock_qty ? (
                          `${part.stock_qty} in stock`
                        ) : (
                          <span className="text-destructive">out of stock</span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {rupees(part.price_paise)}
                    </span>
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
