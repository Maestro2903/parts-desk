import { ArrowUp, MessageSquareText } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cannotWrite, writeToCustomer, type ShopOrder } from "@/lib/api";

/** Common questions, in the language the customer writes in. */
const READY: { label: string; en: string; ta: string; hi: string }[] = [
  {
    label: "Do you still want this?",
    en: "Do you still want this order?",
    ta: "இந்த ஆர்டர் இன்னும் வேண்டுமா?",
    hi: "क्या आपको यह ऑर्डर अभी भी चाहिए?",
  },
  {
    label: "Which bike and year?",
    en: "Which bike is it for, and which year?",
    ta: "எந்த பைக், எந்த வருட மாடல்?",
    hi: "कौन सी बाइक है और किस साल का मॉडल है?",
  },
  {
    label: "Send a photo of the old part",
    en: "Can you send a photo of the old part?",
    ta: "பழைய பார்ட்டின் போட்டோ அனுப்ப முடியுமா?",
    hi: "क्या आप पुराने पार्ट की फोटो भेज सकते हैं?",
  },
  {
    label: "Is another brand fine?",
    en: "We don't have that brand now. Is another brand fine?",
    ta: "அந்த பிராண்ட் இப்போது இல்லை. வேறு பிராண்ட் பரவாயில்லையா?",
    hi: "वह ब्रांड अभी नहीं है। क्या दूसरा ब्रांड चलेगा?",
  },
];

export function Reply({ order, onSent }: { order: ShopOrder; onSent: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Kept until it is sent, so trying again can't send it twice.
  const id = useRef<string | null>(null);

  if (!order.can_write) {
    return (
      <p className="border-t px-4 py-3 text-[0.8125rem] text-muted-foreground">
        {cannotWrite(order)} {order.customer_phone ? "Call them instead." : ""}
      </p>
    );
  }

  const send = async () => {
    const clean = text.trim();
    if (!clean || busy) return;
    id.current ??= crypto.randomUUID();
    setBusy(true);
    setError(null);
    try {
      await writeToCustomer(order.id, id.current, clean);
      id.current = null;
      setText("");
      await onSent();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Not sent. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex min-h-14 shrink-0 flex-col justify-center border-t px-3 py-1"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {error && (
        <p role="alert" className="px-1.5 py-2 text-[0.8125rem] text-destructive">
          {error}
        </p>
      )}
      {order.status === "collecting" && text.trim() && (
        <p className="px-1.5 py-2 text-[0.8125rem] text-muted-foreground">
          Sending this stops the automatic question and moves the order to To approve.
        </p>
      )}
      <div className="flex items-end gap-1 rounded-[1.25rem] bg-muted p-1 transition-shadow focus-within:bg-card focus-within:shadow-[0_0_0_1.5px_var(--ring)]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Ready-made questions"
              className="rounded-full text-muted-foreground"
            >
              <MessageSquareText aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="top"
            className="w-64"
            onCloseAutoFocus={(event) => {
              // Go to the text, so Enter sends it instead of opening this menu again.
              event.preventDefault();
              box.current?.focus();
            }}
          >
            {READY.map((ready) => (
              <DropdownMenuItem
                key={ready.label}
                onClick={() => {
                  id.current = null;
                  setText(ready[order.language]);
                }}
              >
                {ready.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <textarea
          ref={box}
          value={text}
          rows={1}
          maxLength={1000}
          aria-label={`Message to ${order.customer_name}`}
          placeholder="Write to the customer"
          onChange={(event) => {
            id.current = null;
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            const typing = event.nativeEvent.isComposing || event.keyCode === 229;
            if (event.key === "Enter" && !event.shiftKey && !typing) {
              event.preventDefault();
              void send();
            }
          }}
          className="field-sizing-content max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 outline-none placeholder:text-muted-foreground sm:text-sm sm:leading-6"
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Send"
          disabled={!text.trim() || busy}
          className="rounded-full disabled:opacity-30"
        >
          <ArrowUp aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}
