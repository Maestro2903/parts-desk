import { cn } from "cn";

/** At this many or fewer, customers see the number. */
const LOW = 5;

/**
 * How much a customer can get. Plenty is quiet, a few is amber with a half-full mark, and none is
 * red with a crossed one, so nobody has to tell the colours apart.
 */
export function Stock({ qty }: { qty: number }) {
  if (qty > LOW) {
    return <span className="text-[0.8125rem] text-muted-foreground">In stock</span>;
  }
  return (
    <span
      className={cn(
        "inline-flex h-5.5 items-center gap-1 rounded-full pr-2 pl-1.5 text-xs font-medium whitespace-nowrap tabular-nums",
        qty ? "bg-look-soft text-look" : "bg-destructive/10 text-destructive",
      )}
    >
      <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden="true">
        <circle cx="6" cy="6" r="4.25" stroke="currentColor" strokeWidth="1.5" />
        {qty ? (
          <path d="M1.75 6a4.25 4.25 0 0 0 8.5 0Z" fill="currentColor" />
        ) : (
          <path d="m3 9 6-6" stroke="currentColor" strokeWidth="1.5" />
        )}
      </svg>
      {qty ? `Only ${qty} left` : "Out of stock"}
    </span>
  );
}
