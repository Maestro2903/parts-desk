import { cn } from "cn";
import type { OrderStatus } from "@/lib/api";

const LOOK = {
  awaiting_approval: ["To approve", "bg-[#3b82f6]"],
  collecting: ["No answer yet", "bg-[#8b5cf6]"],
  confirmed: ["Confirmed", "bg-[#17966c]"],
  rejected: ["Declined", "bg-[#d5453b]"],
  cancelled: ["Cancelled", "bg-input"],
  look: ["Needs a look", "bg-[#e29a1f]"],
} as const;

export function Status(props: { status: OrderStatus; look?: boolean; plain?: boolean }) {
  const [label, colour] =
    LOOK[props.look && props.status === "awaiting_approval" ? "look" : props.status];
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap",
        !props.plain && "h-6 rounded-md px-2 shadow-control",
      )}
    >
      <span className={cn("size-2 rounded-[3px]", colour)} aria-hidden="true" />
      {label}
    </span>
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
