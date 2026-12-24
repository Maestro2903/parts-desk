import { cn } from "cn";
import { Check, CheckCheck } from "lucide-react";
import { time } from "@/lib/api";

/** One chat bubble. Bubbles from the same person sit close together with squared-off joins. */
export function ChatLine(props: {
  text: string;
  /** The voice note or photo this text was read from. */
  media?: React.ReactNode;
  mine: boolean;
  /** Who wrote it, when that isn't clear from the side it is on. */
  by?: string;
  first?: boolean;
  last?: boolean;
  time?: string;
  read: boolean;
  compact?: boolean;
  /** Why this reply never reached the customer. Only staff see it. */
  problem?: string | null;
}) {
  const { mine, first = true, last = true } = props;
  const Tick = props.read ? CheckCheck : Check;
  return (
    <div className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
      <div
        className={cn(
          "w-fit max-w-[85%] rounded-[1.125rem] px-3.5 py-2 leading-normal wrap-anywhere whitespace-pre-line",
          props.compact ? "text-[0.875rem]" : "text-[0.9688rem] sm:max-w-[34rem]",
          mine ? "bg-sent" : "bg-card shadow-[0_0_0_1px_var(--edge)]",
          mine ? !first && "rounded-tr-md" : !first && "rounded-tl-md",
          mine ? "rounded-br-md" : "rounded-bl-md",
          !last && "mb-0",
        )}
      >
        {props.by && <span className="block text-xs font-semibold text-brand">{props.by}</span>}
        {props.media}
        {props.text}
        <span className="float-right mt-1.5 ml-3 flex items-center gap-1 text-[0.6875rem] leading-none text-muted-foreground tabular-nums">
          {props.time && time(props.time)}
          {mine && (
            <>
              <Tick className={cn("size-3.5", props.read && "text-brand")} aria-hidden="true" />
              <span className="sr-only">{props.read ? "Read" : "Sending"}</span>
            </>
          )}
        </span>
      </div>
      {props.problem && (
        <p className="mt-1 max-w-[85%] text-xs text-destructive">Not delivered. {props.problem}</p>
      )}
    </div>
  );
}
