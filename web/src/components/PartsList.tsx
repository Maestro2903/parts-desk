import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadParts, rupees, type Part } from "@/lib/api";

export function PartsList({ onPick }: { onPick: (name: string) => void }) {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  const load = () => {
    setFailed(false);
    loadParts().then(setParts, () => setFailed(true));
  };
  useEffect(load, []);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (parts ?? []).filter((part) => {
      const text = `${part.name} ${part.brand} ${part.sku}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [parts, search]);

  return (
    <section aria-label="Parts in this shop" className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="border-b px-5 pt-4 pb-3">
        <h2 className="text-lg font-bold">Parts in this shop</h2>
        <p className="text-sm text-muted-foreground">
          Every part, price and stock count is made up. Tap one to add it to your message.
        </p>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search parts"
          placeholder="Search by part or bike"
          className="mt-3 h-10 w-full rounded-md border border-input bg-background/40 px-3 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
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
          <p className="p-5">No part matches "{search}".</p>
        ) : (
          <ul className="divide-y">
            {shown.map((part) => (
              <li key={part.id}>
                <button
                  type="button"
                  onClick={() => onPick(part.name)}
                  className="flex w-full items-baseline justify-between gap-4 px-5 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="min-w-0">
                    <span className="block leading-snug">{part.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {part.brand}, {part.stock_qty ? `${part.stock_qty} in stock` : "out of stock"}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {rupees(part.price_paise)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
