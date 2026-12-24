import { cn } from "cn";
import { Check, CheckCheck } from "lucide-react";
import { time } from "@/lib/api";

/** Makes web addresses in a message tappable. */
function linked(text: string) {
  return text.split(/(https:\/\/\S*[^\s.,;:!?)\]])/).map((piece, index) =>
    index % 2 ? (
      <a
        key={index}
        href={piece}
        target="_blank"
        rel="noreferrer"
        className="font-medium text-brand underline underline-offset-2"
      >
        {piece.replace(/^https:\/\//, "").replace(/(\/bill\/\w{6})\w+/, "$1…")}
      </a>
    ) : (
      piece
    ),
  );
}

/** One chat bubble. Bubbles from the same person sit close together with squared-off joins. */
export function ChatLine(props: {
  text: string;
  /** The voice note or photo this text was read from. */
  media?: React.ReactNode;
  mine: boolean;
  /** On the staff side, the shop's own messages are on the right and hold the links. */
  linkMine?: boolean;
  /** Who wrote it, when that isn't clear from the side it is on. */
  by?: string;
  first?: boolean;
  last?: boolean;
  time?: string;
  read: boolean;
  compact?: boolean;
  /** It just arrived, so it moves in. */
  fresh?: boolean;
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
          props.compact ? "text-[0.875rem]" : "text-[0.9688rem] sm:max-w-[min(80%,34rem)]",
          "shadow-bubble",
          mine ? "bg-sent" : "bg-bubble",
          mine ? !first && "rounded-tr-md" : !first && "rounded-tl-md",
          mine ? "rounded-br-md" : "rounded-bl-md",
          !last && "mb-0",
          props.fresh && "animate-bubble",
          mine ? "origin-bottom-right" : "origin-bottom-left",
        )}
      >
        {props.by && <span className="block text-xs font-semibold text-brand">{props.by}</span>}
        {props.media}
        {mine && !props.linkMine ? props.text : linked(props.text)}
        <span
          className={cn(
            "float-right mt-1.5 ml-3 flex items-center gap-1 text-[0.6875rem] leading-none text-muted-foreground tabular-nums",
            mine && "dark:text-foreground/70",
          )}
        >
          {props.time && time(props.time)}
          {mine && (
            <>
              <Tick
                key={String(props.read)}
                className={cn(
                  "size-3.5 animate-in duration-300 fade-in-0",
                  props.read && "text-brand",
                )}
                aria-hidden="true"
              />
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
