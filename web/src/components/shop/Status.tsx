import { cn } from "cn";
import type { OrderStatus } from "@/lib/api";

const LOOK = {
  awaiting_approval: ["To approve", "bg-[#3b82f6]"],
  confirmed: ["Confirmed", "bg-[#17966c]"],
  rejected: ["Declined", "bg-[#d5453b]"],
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
