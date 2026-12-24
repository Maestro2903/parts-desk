"use client";

import { cn } from "cn";
import {
  ArrowUp,
  Camera,
  ChevronRight,
  Loader2,
  Mic,
  Package,
  ReceiptText,
  RotateCcw,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Bill, BillLink } from "@/components/Bill";
import { ChatLine } from "@/components/ChatLine";
import { SignIn } from "@/components/chat/SignIn";
import { ShopPanel, type Tab } from "@/components/chat/ShopPanel";
import { Recorder } from "@/components/chat/Recorder";
import { Logo } from "@/components/Logo";
import { ChatLoading } from "@/components/Loading";
import { MediaView } from "@/components/MediaView";
import { shrink } from "@/components/PartPhoto";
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  ApiError,
  cancelOwnOrder,
  hasChat,
  leaveChat,
  loadAbilities,
  loadOwnMedia,
  readMessages,
  sendMedia,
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

type Pending = { id: string; text: string; file?: Blob; error: string | null };

/** The summary the shop's reply carries. The bill shows the same lines, so only the rest is text. */
const isSummary = (message: ChatMessage) =>
  message.direction === "out" &&
  !message.staff &&
  message.order_id !== null &&
  (message.kind === "confirmation" || (message.kind === "text" && message.body.includes("\n\n")));

const longDay = new Intl.DateTimeFormat("en-IN", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dayName = (iso: string) => {
  const day = new Date(iso);
  const today = new Date();
  if (day.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  return day.toDateString() === today.toDateString() ? "Yesterday" : longDay.format(day);
};

export default function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orders, setOrders] = useState<Record<string, Slip>>({});
  const [me, setMe] = useState<{ name: string; phone: string } | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<Tab>("parts");
  // On a phone the panel is a sheet over the chat. On a wide screen it is always there.
  const [sheet, setSheet] = useState(false);
  const [can, setCan] = useState({ voice: false, photos: false });
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastSeq = useRef(0);
  // The same as `me`, for a message sent in the moment they sign in.
  const signedIn = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const sending = pending !== null && pending.error === null;

  const merge = useCallback((found: Conversation) => {
    setSlip(found.slip);
    setOrders(found.orders);
    setMe({ name: found.name, phone: found.phone });
    signedIn.current = true;
    setMessages((now) => {
      const known = new Set(now.map((message) => message.seq));
      const all = [...now, ...found.messages.filter((message) => !known.has(message.seq))];
      lastSeq.current = all.at(-1)?.seq ?? 0;
      return all;
    });
  }, []);

  const signedOut = useCallback(() => {
    lastSeq.current = 0;
    signedIn.current = false;
    setMessages([]);
    setOrders({});
    setMe(null);
    setSlip(null);
    setPending(null);
    setLoadError(null);
    setTab("parts");
    setSheet(false);
  }, []);

  const refresh = useCallback(async () => {
    if (!hasChat()) return;
    try {
      merge(await readMessages(lastSeq.current));
      setLoadError(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return signedOut();
      setLoadError(error instanceof ApiError ? error.message : "Your chat didn't load.");
    }
  }, [merge, signedOut]);

  useEffect(() => {
    void refresh().finally(() => setReady(true));
    // Without an answer the buttons stay hidden, and typing still works.
    loadAbilities().then(setCan, () => undefined);
    const say = new URLSearchParams(location.search).get("say");
    if (say) {
      setDraft(say.slice(0, 1000));
      history.replaceState(null, "", "/");
    }
  }, [refresh]);

  // Look for the shop's messages for 15 minutes after anything new, and when they come back.
  const newest = messages.at(-1)?.seq;
  const waiting = slip !== null && Date.now() - Date.parse(slip.created_at) < 3 * 86_400_000;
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
  }, [waiting, newest, refresh]);

  useEffect(() => {
    setSlow(false);
    if (!sending) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, [sending]);

  // A retry reuses the same ID, so a message that did arrive can't become a second order.
  const deliver = async (id: string, text: string, file?: Blob) => {
    setPending({ id, text, file, error: null });
    setProblem(null);
    try {
      merge(
        await (file
          ? sendMedia(lastSeq.current, id, file)
          : sendMessage(lastSeq.current, id, text)),
      );
      setPending(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // Kept in the box, to send once they are back in.
        signedOut();
        if (!file) setDraft(text);
        return;
      }
      // A refused file will be refused again, so say why and let them pick another.
      if (file && error instanceof ApiError && [409, 413].includes(error.status)) {
        setPending(null);
        setProblem(error.message);
        return;
      }
      setPending({ id, text, file, error: error instanceof Error ? error.message : "Not sent." });
    }
  };

  const send = (text: string) => {
    const clean = text.trim();
    if (!clean || pending) return;
    if (!signedIn.current) {
      // Kept until they sign in, then sent.
      setDraft(clean);
      document.getElementById("chat-sign-in")?.focus();
      return;
    }
    setDraft("");
    void deliver(crypto.randomUUID(), clean);
  };

  const sendPhoto = async (file: File | undefined) => {
    if (!file || pending) return;
    try {
      void deliver(crypto.randomUUID(), "Photo", await shrink(file));
    } catch {
      setProblem("That file can't be opened as a photo. Try another one.");
    }
  };

  const write = (text: string) => {
    setDraft((now) => (now.trim() ? `${now.trim()}\n${text}` : text));
    setSheet(false);
    requestAnimationFrame(() =>
      (signedIn.current ? input.current : document.getElementById("chat-sign-in"))?.focus(),
    );
  };

  const repeat = (order: Slip) =>
    write(order.lines.map((line) => `${line.name} x ${line.qty ?? 1}`).join("\n"));

  const last = messages.at(-1);
  const empty = ready && messages.length === 0 && !pending && !loadError;
  // Each order has one bill, shown with the newest message about it.
  const billAt = new Map<string, number>();
  for (const message of messages) {
    if (isSummary(message) && message.order_id) billAt.set(message.order_id, message.seq);
  }

  const open = (next: Tab) => {
    setTab(next);
    // On a wide screen the panel is already beside the chat.
    if (!window.matchMedia("(min-width: 64rem)").matches) setSheet(true);
  };
  const panel = (
    <ShopPanel
      tab={tab}
      onTab={setTab}
      orders={Object.values(orders).sort((a, b) => b.order_no - a.order_no)}
      onPart={(name) => write(`${name} x 1`)}
      onRepeat={repeat}
      onCancel={async (order) => merge(await cancelOwnOrder(lastSeq.current, order.order_no))}
      me={me}
      onSignOut={async () => {
        await leaveChat();
        signedOut();
        setDraft("");
      }}
    />
  );

  return (
    <div className="flex h-dvh flex-col lg:p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden bg-card lg:rounded-2xl lg:shadow-card">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b px-3 sm:px-5">
          <Logo className="size-9 shrink-0" />
          <div className="min-w-0">
            <h1 className="truncate text-base leading-tight font-semibold">Parts Desk</h1>
            <p className="truncate text-[0.8125rem] text-muted-foreground">Bike spare parts</p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" onClick={() => open("parts")} className="px-2.5 lg:hidden">
              <Package className="max-sm:hidden" aria-hidden="true" />
              Parts
            </Button>
            <Button variant="ghost" onClick={() => open("orders")} className="px-2.5 lg:hidden">
              <ReceiptText className="max-sm:hidden" aria-hidden="true" />
              Orders
            </Button>
            <ThemeButton className="text-muted-foreground" />
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <MessageScrollerProvider autoScroll>
              <MessageScroller className="thread flex-1">
                <MessageScrollerViewport>
                  <MessageScrollerContent
                    role="log"
                    aria-label="Chat"
                    className="mx-auto w-full max-w-3xl gap-0.5 px-3 py-5 sm:px-6"
                  >
                    {!ready && <ChatLoading className="pt-4" />}
                    {empty && (
                      <MessageScrollerItem className="mx-auto my-auto w-full max-w-lg py-4">
                        <h2 className="text-2xl leading-tight font-semibold text-balance sm:text-[1.75rem]">
                          Which parts do you need?
                        </h2>
                        <p className="mt-2 text-[0.9375rem] text-muted-foreground">
                          Say the part, the bike and how many, in Tamil, Hindi, English or a mix.{" "}
                          {can.voice &&
                            can.photos &&
                            "You can also record it or send a photo of a list."}{" "}
                          The shop checks every order before it's confirmed.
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
                        <p className="mt-4 text-[0.8125rem] text-muted-foreground">
                          This is a demo shop, so no real orders are placed.
                        </p>
                      </MessageScrollerItem>
                    )}

                    {messages.map((message, index) => {
                      const mine = message.direction === "in";
                      const before = messages[index - 1];
                      const day = dayName(message.created_at);
                      const newDay = !before || dayName(before.created_at) !== day;
                      const first = newDay || before.direction !== message.direction;
                      const order = message.order_id ? orders[message.order_id] : undefined;
                      const summary = isSummary(message) && order;
                      const bill = summary && billAt.get(message.order_id!) === message.seq;
                      const text = summary
                        ? message.kind === "confirmation"
                          ? message.body.split("\n")[0]
                          : message.body.split("\n\n").at(-1)!
                        : message.options.length
                          ? // The choices are buttons here, so leave out their lines.
                            message.body.split("\n").slice(0, -message.options.length).join("\n")
                          : message.body;
                      return (
                        <Fragment key={message.seq}>
                          {newDay && (
                            <p className="mx-auto my-4 rounded-full bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-[0_0_0_1px_var(--edge)] first:mt-auto">
                              {day}
                            </p>
                          )}
                          <MessageScrollerItem
                            messageId={String(message.seq)}
                            className={cn("animate-rise", first && !newDay && "mt-3.5")}
                          >
                            <ChatLine
                              text={text}
                              media={
                                message.media && (
                                  <MediaView
                                    kind={message.kind === "image" ? "image" : "voice"}
                                    load={() => loadOwnMedia(message.seq)}
                                  />
                                )
                              }
                              mine={mine}
                              by={message.staff ? "From the shop" : undefined}
                              first={first}
                              last={messages[index + 1]?.direction !== message.direction}
                              time={message.created_at}
                              read={message.status === "done"}
                            />
                            {bill && (
                              <div className="mt-2">
                                <Bill slip={order}>
                                  <BillLink slip={order} />
                                  {order.status === "confirmed" && (
                                    <button
                                      type="button"
                                      onClick={() => repeat(order)}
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
                        </Fragment>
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
                              onClick={() => void deliver(pending.id, pending.text, pending.file)}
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
              <div
                role="alert"
                className="flex items-center justify-between gap-3 border-t px-4 py-2"
              >
                <p className="text-destructive">{loadError}</p>
                <Button size="sm" variant="outline" onClick={() => void refresh()}>
                  Try again
                </Button>
              </div>
            )}

            {slip?.status === "collecting" && <SoFar slip={slip} />}
            {ready && !me && !loadError && (
              <SignIn
                waiting={Boolean(draft.trim())}
                onDone={async () => {
                  merge(await readMessages(lastSeq.current));
                  if (draft.trim()) send(draft);
                }}
              />
            )}
            <form
              hidden={!me}
              className="shrink-0 border-t p-2.5 [&[hidden]]:hidden pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:p-3"
              onSubmit={(event) => {
                event.preventDefault();
                send(draft);
              }}
            >
              {problem && (
                <p
                  role="alert"
                  className="mx-auto mb-2 max-w-3xl px-2 text-[0.8125rem] text-destructive"
                >
                  {problem}
                </p>
              )}
              {recording && (
                <Recorder
                  onCancel={() => setRecording(false)}
                  onError={(message) => {
                    setRecording(false);
                    setProblem(message);
                  }}
                  onDone={(file) => {
                    setRecording(false);
                    void deliver(crypto.randomUUID(), "Voice note", file);
                  }}
                />
              )}
              <div
                hidden={recording}
                className="mx-auto flex max-w-3xl items-end gap-1.5 rounded-[1.375rem] bg-muted p-1 pl-4 transition-shadow focus-within:bg-card focus-within:shadow-[0_0_0_1.5px_var(--ring)] [&[hidden]]:hidden"
              >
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
                {can.photos && !draft.trim() && (
                  <>
                    <input
                      ref={photoInput}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(event) => {
                        void sendPhoto(event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Send a photo"
                      disabled={pending !== null}
                      className="rounded-full"
                      onClick={() => photoInput.current?.click()}
                    >
                      <Camera className="size-4.5" aria-hidden="true" />
                    </Button>
                  </>
                )}
                {can.voice && !draft.trim() ? (
                  <Button
                    type="button"
                    size="icon"
                    aria-label="Record a voice note"
                    disabled={pending !== null}
                    className="rounded-full disabled:opacity-30"
                    onClick={() => {
                      setProblem(null);
                      if (navigator.mediaDevices && "MediaRecorder" in window) setRecording(true);
                      else setProblem("This browser can't record. Type your message instead.");
                    }}
                  >
                    <Mic className="size-4.5" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="icon"
                    aria-label="Send"
                    disabled={!draft.trim() || pending !== null}
                    className="rounded-full disabled:opacity-30"
                  >
                    <ArrowUp className="size-4.5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </form>
          </main>

          <aside
            aria-label="Parts and orders"
            className="hidden min-h-0 w-[21rem] shrink-0 flex-col border-l lg:flex xl:w-[23rem]"
          >
            {panel}
          </aside>
        </div>
      </div>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="h-[88dvh] gap-0 rounded-t-2xl pt-10 lg:hidden">
          <SheetTitle className="sr-only">Parts and orders</SheetTitle>
          <SheetDescription className="sr-only">
            Pick a part to add it to your message, or see your orders.
          </SheetDescription>
          {panel}
        </SheetContent>
      </Sheet>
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
