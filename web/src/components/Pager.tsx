import { Glide } from "@/components/Glide";
import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** 1 ... 4 5 6 ... 12: always the ends, the current page and its neighbours. */
const numbers = (page: number, pages: number): (number | null)[] => {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, pages - 4));
  const to = Math.min(pages - 1, Math.max(page + 1, 5));
  const middle = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(from > 2 ? [null] : []), ...middle, ...(to < pages - 1 ? [null] : []), pages];
};

export function Pager(props: {
  page: number;
  size: number;
  total: number;
  what: string;
  onPage: (page: number) => void;
  onSize?: (size: number) => void;
  sizes?: number[];
  compact?: boolean;
}) {
  const { page, size, total } = props;
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  return (
    <nav
      aria-label={`Pages of ${props.what}`}
      className="flex h-14 shrink-0 items-center justify-between gap-3 border-t px-3 text-[0.8125rem] lg:px-4"
    >
      <div className="flex items-center gap-4">
        <p className="whitespace-nowrap text-muted-foreground tabular-nums" aria-live="polite">
          <span className="font-medium text-foreground">
            {from} to {to}
          </span>{" "}
          of {total}
          {!props.compact && ` ${props.what}`}
        </p>
        {props.onSize && (
          <div className="hidden items-center gap-2 text-muted-foreground md:flex">
            <span id="rows">Rows</span>
            <Select value={String(size)} onValueChange={(value) => props.onSize?.(Number(value))}>
              <SelectTrigger size="sm" aria-labelledby="rows" className="w-18">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(props.sizes ?? [10, 25, 50, 100]).map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      <div className="relative flex items-center gap-1">
        {!props.compact && <Glide className="rounded-md bg-card shadow-control" />}
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={page <= 1}
          onClick={() => props.onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        {!props.compact &&
          numbers(page, pages).map((number, index) =>
            number === null ? (
              <span
                key={`gap-${index}`}
                className="w-6 text-center text-muted-foreground max-sm:hidden"
              >
                ...
              </span>
            ) : (
              <button
                key={number}
                type="button"
                aria-label={`Page ${number}`}
                aria-current={number === page ? "page" : undefined}
                onClick={() => props.onPage(number)}
                className={cn(
                  "relative h-8 min-w-8 rounded-md px-2 font-medium text-muted-foreground tabular-nums transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:hidden",
                  number === page && "text-foreground",
                )}
              >
                {number}
              </button>
            ),
          )}
        <span className={cn("px-1 tabular-nums", !props.compact && "sm:hidden")}>
          {page} / {pages}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={page >= pages}
          onClick={() => props.onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
