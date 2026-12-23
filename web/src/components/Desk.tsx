"use client";


import { cn } from "cn";
import { Check, CheckCheck, SendHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { OrderSlip } from "@/components/OrderSlip";
import { PartsList } from "@/components/PartsList";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  forgetChat,
  hasChat,
  readMessages,
  sendMessage,
  type ChatMessage,
  type Conversation,
  type Slip,
} from "@/lib/api";

const EXAMPLES = [
  { lang: "ta", text: "ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு, ஹாரன் ஒன்று" },
  { lang: "hi", text: "स्प्लेंडर का क्लच प्लेट 1 और एयर फिल्टर 2 चाहिए" },
  { lang: "ta-Latn", text: "anna pulsar 150 ku brake pad rendu venum" },
  { lang: "en", text: "Jupiter side mirror 2" },
];

type Pending = { id: string; text: string; error: string | null };
type View = "chat" | "slip" | "parts";
const VIEWS: { id: View; label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "slip", label: "Order slip" },
  { id: "parts", label: "Parts" },
];

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });

export default function Desk() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<View>("chat");
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastSeq = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const sending = pending !== null && pending.error === null;

  const merge = useCallback((found: Conversation) => {
    setSlip(found.slip);
    setMessages((now) => {
      const known = new Set(now.map((message) => message.seq));
      const all = [...now, ...found.messages.filter((message) => !known.has(message.seq))];
      lastSeq.current = all.at(-1)?.seq ?? 0;
      return all;
    });
  }, []);

  const refresh = useCallback(async () => {
    if (!hasChat()) return;
    try {
      merge(await readMessages(lastSeq.current));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : "Your chat didn't load.");
    }
  }, [merge]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Look for the shop's answer only while one is expected and the page is open.
  const waiting = slip?.status === "awaiting_approval";
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (!document.hidden && Date.now() - started < 15 * 60_000) void refresh();
    }, 8000);
    const onReturn = () => !document.hidden && void refresh();
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [waiting, refresh]);

  useEffect(() => {
    setSlow(false);
    if (!sending) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, [sending]);

  // A retry reuses the same ID, so a message that did arrive can't become a second order.
  const deliver = async (id: string, text: string) => {
    setPending({ id, text, error: null });
    try {
      merge(await sendMessage(lastSeq.current, id, text));
      setPending(null);
    } catch (error) {
      setPending({ id, text, error: error instanceof Error ? error.message : "Not sent." });
    }
  };

  const send = (text: string) => {
    const clean = text.trim();
    if (!clean || pending) return;
    setDraft("");
    setView("chat");
    void deliver(crypto.randomUUID(), clean);
  };

  const pickPart = (name: string) => {
    setDraft((now) => (now.trim() ? `${now.trim()}\n${name} x 1` : `${name} x 1`));
    setView("chat");
    requestAnimationFrame(() => input.current?.focus());
  };

  const startAgain = () => {
    forgetChat();
    lastSeq.current = 0;
    setMessages([]);
    setSlip(null);
    setPending(null);
    setLoadError(null);
    input.current?.focus();
  };

  const last = messages.at(-1);
  const empty = messages.length === 0 && !pending;

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-5 lg:p-5">
      <nav aria-label="Views" className="flex shrink-0 bg-primary px-2 lg:hidden">
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={view === item.id ? "page" : undefined}
            onClick={() => setView(item.id)}
            className={cn(
              "h-12 flex-1 border-b-[3px] border-transparent font-semibold text-primary-foreground/80 outline-none focus-visible:bg-white/15",
              view === item.id && "border-white text-primary-foreground",
            )}
          >
            {item.label}
            {item.id === "slip" && slip && (
              <span className="ml-1.5 tabular-nums">({slip.lines.length})</span>
            )}
          </button>
        ))}
      </nav>

      <main
        className={cn(
          "min-h-0 flex-1 flex-col overflow-hidden bg-thread lg:flex lg:rounded-lg",
          view === "chat" ? "flex" : "hidden",
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-4 bg-card px-4 py-3 lg:bg-primary lg:text-primary-foreground">
          <div className="min-w-0">
            <h1 className="text-lg leading-tight font-bold">Parts Desk</h1>
            <p className="text-sm leading-tight text-muted-foreground lg:text-primary-foreground/85">
              Demo spare parts shop. No real orders are placed.
            </p>
          </div>
          {!empty && (
            <Button
              variant="ghost"
              size="sm"
              disabled={sending}
              onClick={startAgain}
              className="text-sm lg:hover:bg-white/15 lg:hover:text-primary-foreground"
            >
              New chat
            </Button>
          )}
        </header>

        <MessageScrollerProvider autoScroll>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent
                role="log"
                aria-label="Chat"
                className="gap-1.5 px-3 py-4 sm:px-6"
              >
                {empty && (
                  <MessageScrollerItem className="mt-auto">
                    <h2 className="text-2xl leading-tight font-bold text-balance">
                      Order bike and scooter parts by message
                    </h2>
                    <p className="mt-2 max-w-[52ch]">
                      Write in Tamil, Hindi or English, or mix them. Say the part, the bike and how
                      many. Or try one of these:
                    </p>
                    <ul className="mt-4 flex flex-col items-start gap-2">
                      {EXAMPLES.map((example) => (
                        <li key={example.text}>
                          <Button
                            variant="outline"
                            lang={example.lang}
                            onClick={() => send(example.text)}
                            className="h-auto min-h-11 justify-start bg-card px-3.5 py-2 text-left text-base font-normal whitespace-normal"
                          >
                            {example.text}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </MessageScrollerItem>
                )}

                {messages.map((message) => (
                  <MessageScrollerItem
                    key={message.seq}
                    messageId={String(message.seq)}
                    className={message.direction === "in" ? "mt-2.5 first:mt-auto" : undefined}
                  >
                    <Line
                      // The options are shown as buttons, so only the question itself is needed.
                      text={message.options.length ? message.body.split("\n")[0] : message.body}
                      mine={message.direction === "in"}
                      time={message.created_at}
                      read={message.status === "done"}
                      important={message.kind === "confirmation"}
                    />
                    {message === last && message.options.length > 0 && !pending && (
                      <div className="mt-1.5 flex max-w-[85%] flex-col gap-1.5 sm:max-w-[70%]">
                        {message.options.map((option) => (
                          <Button
                            key={option}
                            variant="outline"
                            onClick={() => send(option)}
                            className="h-auto min-h-11 bg-card py-2 text-base font-semibold whitespace-normal text-primary"
                          >
                            {option}
                          </Button>
                        ))}
                      </div>
                    )}
                  </MessageScrollerItem>
                ))}

                {pending && (
                  <MessageScrollerItem messageId={pending.id} className="mt-2.5 first:mt-auto">
                    <Line text={pending.text} mine read={false} />
                    {pending.error ? (
                      <div
                        role="alert"
                        className="mt-1.5 flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
                      >
                        <p className="text-sm text-destructive">{pending.error}</p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void deliver(pending.id, pending.text)}
                        >
                          Send again
                        </Button>
                      </div>
                    ) : (
                      <div role="status" className="mt-1.5">
                        <Bubble variant="secondary">
                          <BubbleContent className="flex min-h-10 items-center gap-1.5 text-base">
                            {slow ? (
                              "The server was asleep. This can take up to a minute."
                            ) : (
                              <>
                                <span className="sr-only">Checking the parts list</span>
                                {[0, 200, 400].map((delay) => (
                                  <span
                                    key={delay}
                                    className="wait-dot size-2 rounded-full bg-muted-foreground"
                                    style={{ animationDelay: `${delay}ms` }}
                                  />
                                ))}
                              </>
                            )}
                          </BubbleContent>
                        </Bubble>
                      </div>
                    )}
                  </MessageScrollerItem>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>

        {loadError && (
          <div role="alert" className="flex items-center justify-between gap-3 bg-card px-4 py-2">
            <p className="text-sm text-destructive">{loadError}</p>
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        )}

        <form
          className="flex shrink-0 items-end gap-2 bg-card p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <Textarea
            ref={input}
            value={draft}
            rows={1}
            maxLength={1000}
            aria-label="Message"
            placeholder="Type a message"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              const typing = event.nativeEvent.isComposing;
              if (event.key === "Enter" && !event.shiftKey && !typing) {
                event.preventDefault();
                send(draft);
              }
            }}
            className="field-sizing-content max-h-36 min-h-11 resize-none bg-background/40 text-base leading-snug md:text-base"
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Send"
            disabled={!draft.trim() || pending !== null}
            className="size-11 shrink-0"
          >
            <SendHorizontal className="size-5" />
          </Button>
        </form>
      </main>

      <aside
        className={cn(
          "min-h-0 flex-1 flex-col gap-5 lg:flex",
          view === "chat" ? "hidden" : "flex",
        )}
      >
        <div
          className={cn("shrink-0 lg:block lg:max-h-[60%] lg:overflow-y-auto",
            view === "parts" ? "hidden" : "min-h-0 overflow-y-auto p-4 lg:p-0")}
        >
          <OrderSlip slip={slip} />
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 flex-col overflow-hidden lg:flex lg:rounded-lg",
            view === "slip" ? "hidden" : "flex",
          )}
        >
          <PartsList onPick={pickPart} />
        </div>
      </aside>
    </div>
  );
}

function Line(props: {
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
              {props.time && clock.format(new Date(props.time))}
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
