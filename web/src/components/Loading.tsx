import { cn } from "cn";
import { Skeleton } from "@/components/ui/skeleton";

// Placeholders in the shape of what is coming, so nothing jumps when it arrives.
const WIDE = ["w-44", "w-56", "w-36", "w-48", "w-52", "w-40", "w-60", "w-44"];

/** A table: a name, a few columns on wider screens and an amount. */
export function TableLoading(props: { label: string; rows?: number; photo?: boolean }) {
  return (
    <div role="status" aria-label={props.label}>
      <div className="flex h-10 items-center gap-6 border-b px-4">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="ml-auto h-3 w-12" />
      </div>
      {Array.from({ length: props.rows ?? 10 }, (_, i) => (
        <div
          key={i}
          className={cn("flex items-center gap-4 border-b px-4", props.photo ? "h-14" : "h-12")}
        >
          <Skeleton className="h-3.5 w-5 max-sm:hidden" />
          {props.photo && <Skeleton className="size-10 shrink-0 rounded-lg" />}
          <Skeleton className={cn("h-3.5 max-w-[45%]", WIDE[i % WIDE.length])} />
          <Skeleton className="ml-auto h-3.5 w-24 max-md:hidden" />
          <Skeleton className="h-3.5 w-20 max-sm:hidden md:ml-12" />
          <Skeleton className="h-3.5 w-14 max-sm:ml-auto sm:ml-12" />
        </div>
      ))}
    </div>
  );
}

/** Orders in the narrow list: a name and time, then the parts and the amount. */
export function QueueLoading({ label, rows = 7 }: { label: string; rows?: number }) {
  return (
    <div className="space-y-0.5 p-2" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 px-3 py-3.5">
          <Skeleton className={cn("h-3.5 max-w-full", WIDE[(i + 2) % WIDE.length])} />
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-3 w-12" />
        </div>
      ))}
    </div>
  );
}

/** One order: its number, the customer, the parts and the total. */
export function OrderLoading() {
  return (
    <div
      className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-6"
      role="status"
      aria-label="Loading order"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="space-y-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-3.5 w-44" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-8 w-40" />
        </div>
      </div>
      <div className="mt-5 rounded-2xl shadow-card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="border-b px-4 py-4 sm:px-5">
            <Skeleton className="h-3 w-40" />
            <div className="mt-3 flex justify-between gap-4">
              <Skeleton className={cn("h-4 max-w-[70%]", WIDE[i + 1])} />
              <Skeleton className="h-4 w-14" />
            </div>
            <div className="mt-3 flex items-center justify-between">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-9 w-28" />
            </div>
          </div>
        ))}
        <div className="flex h-15 items-center justify-between px-4 sm:px-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
    </div>
  );
}

const BUBBLES = [
  "h-10 w-56 ml-auto",
  "h-24 w-64",
  "h-10 w-32 ml-auto",
  "h-16 w-60",
  "h-10 w-44 ml-auto",
];

/** A chat, with messages on both sides. */
export function ChatLoading({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Loading messages" className={cn("space-y-4", className)}>
      {BUBBLES.map((shape) => (
        <Skeleton key={shape} className={cn("max-w-[80%] rounded-[1.125rem]", shape)} />
      ))}
    </div>
  );
}

/** The figures over a chart, then two lists. */
export function FiguresLoading() {
  return (
    <div
      role="status"
      aria-label="Loading figures"
      className="mx-auto w-full max-w-5xl overflow-hidden p-4 sm:p-6"
    >
      <div className="rounded-2xl shadow-card">
        <div className="grid grid-cols-2 border-b lg:grid-cols-5 lg:divide-x">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-3 px-5 py-4 last:max-lg:col-span-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-3 w-28 max-w-full" />
            </div>
          ))}
        </div>
        <div className="flex h-76 items-end gap-[3%] px-7 pt-14 pb-10">
          {[40, 65, 30, 80, 55, 45, 90, 60, 35, 70, 50, 75].map((tall, i) => (
            <Skeleton key={i} className="flex-1 rounded-b-none" style={{ height: `${tall}%` }} />
          ))}
        </div>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {[0, 1].map((side) => (
          <div key={side} className="space-y-5 rounded-2xl p-5 shadow-card">
            <Skeleton className="h-4 w-24" />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex justify-between gap-4">
                <Skeleton className={cn("h-3.5 max-w-[70%]", WIDE[i])} />
                <Skeleton className="h-3.5 w-12" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A page of settings or short lists. */
export function PanelLoading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="divide-y rounded-xl shadow-card">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-4">
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className={cn("h-3.5 max-w-full", WIDE[i + 2])} />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  );
}

/** The customer's payment page. */
export function BillLoading() {
  return (
    <main
      className="mx-auto grid max-w-xl gap-5 px-4 py-6 sm:py-10 lg:max-w-6xl lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-8"
      role="status"
      aria-label="Loading"
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-11" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <div className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="mt-3 h-9 w-32" />
          <Skeleton className="mt-6 h-12" />
        </div>
      </div>
      <div className="divide-y rounded-2xl bg-card px-5 shadow-card sm:px-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex justify-between gap-4 py-4">
            <Skeleton className={cn("h-3.5 max-w-[65%]", WIDE[i])} />
            <Skeleton className="h-3.5 w-14" />
          </div>
        ))}
      </div>
    </main>
  );
}
