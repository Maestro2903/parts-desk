"use client";

import { cn } from "cn";
import { ArrowUp, ChevronRight, LayoutList, Loader2, RotateCcw, SquarePen, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bill } from "@/components/Bill";
import { Catalogue } from "@/components/Catalogue";
import { ChatLine } from "@/components/ChatLine";
import { Logo } from "@/components/Logo";
import { ThemeButton } from "@/components/ThemeButton";
import { Button } from "@/components/ui/button";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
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
  { lang: "ta", name: "Tamil", text: "ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு, ஹாரன் ஒன்று" },
  { lang: "hi", name: "Hindi", text: "स्प्लेंडर का क्लच प्लेट 1 और एयर फिल्टर 2 चाहिए" },
  {
    lang: "ta-Latn",
    name: "Tamil in English letters",
    text: "anna pulsar 150 ku brake pad rendu venum",
  },
  { lang: "en", name: "English, with a question to answer", text: "Jupiter side mirror 2" },
];

type Pending = { id: string; text: string; error: string | null };

/** The summary the shop's reply carries. The bill shows the same lines, so only the rest is text. */
const isSummary = (message: ChatMessage) =>
  message.direction === "out" &&
  message.order_id !== null &&
  (message.kind === "confirmation" || (message.kind === "text" && message.body.includes("\n\n")));

export default function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orders, setOrders] = useState<Record<string, Slip>>({});
  const [slip, setSlip] = useState<Slip | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const [draft, setDraft] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastSeq = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const sending = pending !== null && pending.error === null;

  const merge = useCallback((found: Conversation) => {
    setSlip(found.slip);
    setOrders(found.orders);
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
    void refresh().finally(() => setReady(true));
    const say = new URLSearchParams(location.search).get("say");
    if (say) {
      setDraft(say.slice(0, 1000));
      history.replaceState(null, "", "/chat");
    }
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
    void deliver(crypto.randomUUID(), clean);
  };

  const write = (text: string) => {
    setDraft((now) => (now.trim() ? `${now.trim()}\n${text}` : text));
    setBrowsing(false);
    requestAnimationFrame(() => input.current?.focus());
  };

  const startAgain = () => {
    forgetChat();
    lastSeq.current = 0;
    setMessages([]);
    setOrders({});
    setSlip(null);
    setPending(null);
    setLoadError(null);
    input.current?.focus();
  };

  const last = messages.at(-1);
  const empty = ready && messages.length === 0 && !pending && !loadError;
  // Each order has one bill, shown with the newest message about it.
  const billAt = new Map<string, number>();
  for (const message of messages) {
    if (isSummary(message) && message.order_id) billAt.set(message.order_id, message.seq);
  }

  return (
    <div className="mx-auto flex h-dvh max-w-[76rem] lg:gap-3 lg:p-3">
      <main
        className={cn(
          "min-w-0 flex-1 flex-col overflow-hidden bg-card lg:flex lg:rounded-xl lg:shadow-card",
          browsing ? "hidden" : "flex",
        )}
      >
        <header className="flex h-15 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo className="size-9 shrink-0" />
            <span className="min-w-0">
              <h1 className="leading-tight font-semibold">Parts Desk</h1>
              <span className="block truncate text-[0.8125rem] leading-tight text-muted-foreground">
                Demo shop<span className="max-sm:hidden">, no real orders</span>
              </span>
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-0.5">
            {messages.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                disabled={sending}
                onClick={startAgain}
                aria-label="New chat"
              >
                <SquarePen aria-hidden="true" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setBrowsing(true)}
              aria-label="Browse parts"
              className="lg:hidden"
            >
              <LayoutList aria-hidden="true" />
            </Button>
            <ThemeButton className="max-sm:hidden" />
            <Button asChild variant="outline" size="sm" className="ml-1.5">
              <Link href="/shop">Shop side</Link>
            </Button>
          </div>
        </header>

        <MessageScrollerProvider autoScroll>
          <MessageScroller className="thread flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent
                role="log"
                aria-label="Chat"
                className="gap-0.5 px-3 py-5 sm:px-6"
              >
                {empty && (
                  <MessageScrollerItem className="mx-auto my-auto w-full max-w-lg py-4">
                    <h2 className="text-2xl leading-tight font-semibold text-balance sm:text-[1.75rem]">
                      Which parts do you need?
                    </h2>
                    <p className="mt-2 text-[0.9375rem] text-muted-foreground">
                      Say the part, the bike and how many, in Tamil, Hindi, English or a mix.
                    </p>
                    <ul className="mt-6 overflow-hidden rounded-2xl bg-card shadow-card">
                      {EXAMPLES.map((example) => (
                        <li key={example.text} className="border-b last:border-0">
                          <button
                            type="button"
                            onClick={() => send(example.text)}
                            className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent"
                          >
                            <span className="min-w-0">
                              <span
                                lang={example.lang}
                                className="block text-[0.9688rem] leading-normal font-medium"
                              >
                                {example.text}
                              </span>
                              <span className="text-[0.8125rem] text-muted-foreground">
                                {example.name}
                              </span>
                            </span>
                            <ChevronRight
                              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </MessageScrollerItem>
                )}

                {messages.map((message, index) => {
                  const mine = message.direction === "in";
                  const first = messages[index - 1]?.direction !== message.direction;
                  const order = message.order_id ? orders[message.order_id] : undefined;
                  const summary = isSummary(message) && order;
                  const bill = summary && billAt.get(message.order_id!) === message.seq;
                  const text = summary
                    ? message.kind === "confirmation"
                      ? message.body.split("\n")[0]
                      : message.body.split("\n\n").at(-1)!
                    : message.options.length
                      ? message.body.split("\n")[0]
                      : message.body;
                  return (
                    <MessageScrollerItem
                      key={message.seq}
                      messageId={String(message.seq)}
                      className={cn("animate-rise first:mt-auto", first && index > 0 && "mt-3.5")}
                    >
                      <ChatLine
                        text={text}
                        mine={mine}
                        first={first}
                        last={messages[index + 1]?.direction !== message.direction}
                        time={message.created_at}
                        read={message.status === "done"}
                      />
                      {bill && (
                        <div className="mt-2">
                          <Bill slip={order}>
                            {order.status === "awaiting_approval" && (
                              <Button asChild variant="outline" className="mt-3 w-full">
                                <Link href="/shop">Approve it as the shop</Link>
                              </Button>
                            )}
                            {order.status === "confirmed" && (
                              <button
                                type="button"
                                onClick={() =>
                                  write(
                                    order.lines
                                      .map((line) => `${line.name} x ${line.qty}`)
                                      .join("\n"),
                                  )
                                }
                                className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-md font-medium shadow-[inset_0_0_0_1px_var(--rule)] transition-colors outline-none hover:bg-ink/8 focus-visible:ring-2 focus-visible:ring-ink"
                              >
                                <RotateCcw className="size-4" aria-hidden="true" />
                                Order this again
                              </button>
                            )}
                          </Bill>
                        </div>
                      )}
                      {message === last && message.options.length > 0 && (
                        <Options
                          options={message.options}
                          chosen={pending?.text ?? null}
                          onPick={send}
                        />
                      )}
                    </MessageScrollerItem>
                  );
                })}

                {pending && (
                  <MessageScrollerItem
                    messageId={pending.id}
                    className="mt-3.5 animate-rise first:mt-auto"
                  >
                    <ChatLine text={pending.text} mine read={false} />
                    {pending.error ? (
                      <div
                        role="alert"
                        className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
                      >
                        <p className="text-[0.8125rem] text-destructive">{pending.error}</p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void deliver(pending.id, pending.text)}
                        >
                          Send again
                        </Button>
                      </div>
                    ) : (
                      <div role="status" className="mt-3.5 flex">
                        <span className="flex min-h-10 items-center gap-1.5 rounded-[1.125rem] rounded-bl-md bg-card px-4 text-[0.9375rem] shadow-[0_0_0_1px_var(--edge)]">
                          {slow ? (
                            "The server was asleep. This can take up to a minute."
                          ) : (
                            <>
                              <span className="sr-only">Checking the parts list</span>
                              {[0, 160, 320].map((delay) => (
                                <span
                                  key={delay}
                                  className="wait-dot size-1.5 rounded-full bg-muted-foreground"
                                  style={{ animationDelay: `${delay}ms` }}
                                />
                              ))}
                            </>
                          )}
                        </span>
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
          <div role="alert" className="flex items-center justify-between gap-3 border-t px-4 py-2">
            <p className="text-destructive">{loadError}</p>
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        )}

        {slip?.status === "collecting" && <SoFar slip={slip} />}

        <form
          className="shrink-0 border-t p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:p-3"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <div className="flex items-end gap-1.5 rounded-[1.375rem] bg-muted p-1 pl-4 transition-shadow focus-within:bg-card focus-within:shadow-[0_0_0_1.5px_var(--ring)]">
            <textarea
              ref={input}
              value={draft}
              rows={1}
              maxLength={1000}
              aria-label="Message"
              placeholder="Type a message"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // Tamil and Hindi keyboards use Enter to pick a word, which must not send.
                const typing = event.nativeEvent.isComposing || event.keyCode === 229;
                if (event.key === "Enter" && !event.shiftKey && !typing) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              className="field-sizing-content max-h-36 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 outline-none placeholder:text-muted-foreground"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Send"
              disabled={!draft.trim() || pending !== null}
              className="rounded-full disabled:opacity-30"
            >
              <ArrowUp className="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </form>
      </main>

      <aside
        className={cn(
          "min-h-0 w-full flex-col overflow-hidden bg-card lg:flex lg:w-[23.5rem] lg:rounded-xl lg:shadow-card",
          browsing ? "flex" : "hidden",
        )}
      >
        <div className="flex h-12 shrink-0 items-center justify-end px-2 lg:hidden">
          <Button variant="ghost" onClick={() => setBrowsing(false)}>
            <X aria-hidden="true" />
            Back to chat
          </Button>
        </div>
        <Catalogue onPick={(name) => write(`${name} x 1`)} />
      </aside>
    </div>
  );
}

/** The answers to a question. Tapping one sends it and locks the rest. */
function Options(props: {
  options: string[];
  chosen: string | null;
  onPick: (option: string) => void;
}) {
  return (
    <ul className="mt-2 w-full max-w-sm overflow-hidden rounded-2xl bg-card shadow-card">
      {props.options.map((option) => (
        <li key={option} className="border-b last:border-0">
          <button
            type="button"
            disabled={props.chosen !== null}
            onClick={() => props.onPick(option)}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[0.9375rem] font-medium transition-colors outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
          >
            {option}
            {props.chosen === option ? (
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <span
                className="size-4 shrink-0 rounded-full border-[1.5px] border-input"
                aria-hidden="true"
              />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

function SoFar({ slip }: { slip: Slip }) {
  const done = slip.lines.filter((line) => line.settled).length;
  return (
    <div className="flex shrink-0 items-center gap-3 border-t px-4 py-2 text-[0.8125rem]">
      <p className="shrink-0 font-medium tabular-nums">Order {slip.order_no}</p>
      <p className="min-w-0 truncate text-muted-foreground">
        {done} of {slip.lines.length} {slip.lines.length === 1 ? "part" : "parts"} ready. Answer
        above to finish.
      </p>
    </div>
  );
}
