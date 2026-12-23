import { cn } from "cn";
import { Check, CheckCheck } from "lucide-react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { time } from "@/lib/api";

export function ChatLine(props: {
  text: string;
  mine: boolean;
  time?: string;
  read: boolean;
  important?: boolean;
}) {
  const Tick = props.read ? CheckCheck : Check;
  return (
    <Message align={props.mine ? "end" : "start"}>
      <MessageContent>
        <Bubble
          align={props.mine ? "end" : "start"}
          variant="secondary"
          className="max-w-[85%] sm:max-w-[70%]"
        >
          <BubbleContent
            className={cn(
              "px-3 py-1.5 text-base leading-snug whitespace-pre-line",
              props.mine ? "rounded-tr-sm bg-sent!" : "rounded-tl-sm",
              props.important && "border-primary",
            )}
          >
            {props.text}
            <span className="float-right mt-1.5 ml-3 flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              {props.time && time(props.time)}
              {props.mine && (
                <>
                  <Tick className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">{props.read ? "Read" : "Sending"}</span>
                </>
              )}
            </span>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
