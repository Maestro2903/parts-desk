import { cn } from "cn";
import {
  Ban,
  CircleCheck,
  CircleDot,
  CircleX,
  Clock,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { OrderStatus } from "@/lib/api";

/** Each status has its own shape as well as colour, so it can be told apart without colour. */
export const LOOK: Record<OrderStatus | "look", [string, LucideIcon, string]> = {
  awaiting_approval: ["To approve", CircleDot, "text-[#3b82f6]"],
  collecting: ["No answer", Clock, "text-[#8b5cf6]"],
  confirmed: ["Confirmed", CircleCheck, "text-[#17966c]"],
  rejected: ["Declined", CircleX, "text-[#d5453b]"],
  cancelled: ["Cancelled", Ban, "text-muted-foreground"],
  look: ["Needs a look", TriangleAlert, "text-look"],
};

export function Status(props: { status: OrderStatus; look?: boolean; plain?: boolean }) {
  const [label, Icon, colour] =
    LOOK[props.look && props.status === "awaiting_approval" ? "look" : props.status];
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap",
        !props.plain && "h-6 rounded-md px-2 shadow-control",
      )}
    >
      <Icon className={cn("size-3.5", colour)} strokeWidth={2.25} aria-hidden="true" />
      {label}
    </span>
  );
}

/** One status above the order list: how many on top, what they are below. */
export function StatusTab(props: {
  status: OrderStatus;
  count: number | undefined;
  /** Orders here wait for staff. The others are only a record. */
  work: boolean;
  on: boolean;
  onClick: () => void;
}) {
  const [label, Icon, colour] = LOOK[props.status];
  const { count, on } = props;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={count === undefined ? label : `${label}, ${count}`}
      onClick={props.onClick}
      className={cn(
        "-mb-px flex min-w-0 flex-col items-center gap-0.5 rounded-t-lg border-b-2 border-transparent pt-2 pb-2 text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        on && "border-foreground text-foreground",
      )}
    >
      <span className="flex h-6 items-center gap-1.5">
        <Icon className={cn("size-4", colour)} strokeWidth={2.25} aria-hidden="true" />
        <span
          className={cn(
            "text-base tabular-nums",
            props.work && count ? "font-semibold text-foreground" : "font-medium",
          )}
        >
          {count === undefined ? "" : count > 999 ? "999+" : count}
        </span>
      </span>
      <span className="text-[0.8125rem] font-medium whitespace-nowrap">{label}</span>
    </button>
  );
}

export function StockLevel(props: { qty: number; min: number; className?: string }) {
  const { qty, min, className } = props;
  if (qty > min) return null;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap shadow-control",
        className,
      )}
    >
      <span
        className={cn("size-2 rounded-[3px]", qty ? "bg-[#e29a1f]" : "bg-[#d5453b]")}
        aria-hidden="true"
      />
      {qty ? "Low" : "Out"}
    </span>
  );
}
