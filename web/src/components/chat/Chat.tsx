"use client";

import { cn } from "cn";
import { ArrowUp, Camera, Loader2, Mic, Package, ReceiptText, RotateCcw } from "lucide-react";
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
  isChatKey,
  OTHER_CHAT,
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
  { lang: "ta", text: "ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு, ஹாரன் ஒன்று" },
  { lang: "hi", text: "स्प्लेंडर का क्लच प्लेट 1 और एयर फिल्टर 2 चाहिए" },
  {
    lang: "ta-Latn",
    text: "anna pulsar 150 ku brake pad rendu venum",
  },
  { lang: "en", text: "Jupiter side mirror 2" },
];

const LONGEST = 3000; // the server refuses more

/** Messages, the box and the sign-in share one column, so lines stay short on a wide screen. */
const COLUMN = "mx-auto w-full max-w-[46rem] px-3 sm:px-6";
/** From here on, the parts list is always beside the chat. */
const WIDE = "(min-width: 64rem)";

/** A line the parts list wrote, such as "Air Filter - TVS Jupiter 110 x 2". */
const picks = (draft: string) =>
  new Map(
    draft
      .split("\n")
      .map((line) => /^(.+) x (\d+)$/.exec(line.trim()))
      .flatMap((found) => (found ? [[found[1], Number(found[2])] as const] : [])),
  );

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
  const [orderCount, setOrderCount] = useState(0);
  const [me, setMe] = useState<{ name: string; phone: string } | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<Tab>("parts");
  // On a phone the panel is a sheet over the chat. On a wide screen it is always there.
  const [sheet, setSheet] = useState(false);
  const [side, setSide] = useState<"bottom" | "right">("bottom");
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

  // What the server is sure to have, and the message on its way.
  const saved = useRef(new Set<string>());
  const onItsWay = useRef<string | null>(null);
  // Bubbles already on screen, so only new ones move in.
  const seen = useRef<Set<string> | null>(null);

  const merge = useCallback((found: Conversation) => {
    setSlip(found.slip);
    setOrders(found.orders);
    setOrderCount(found.order_count);
    setMe({ name: found.name, phone: found.phone });
    signedIn.current = true;
    seen.current ??= new Set(found.messages.map((message) => message.external_id));
    setMessages((now) => {
      // A message seen before may have been answered since, so the newer copy wins.
      const bySeq = new Map([...now, ...found.messages].map((message) => [message.seq, message]));
      const all = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
      const open = all.slice(-20).find((message) => message.status === "received");
      lastSeq.current = open ? open.seq - 1 : (all.at(-1)?.seq ?? 0);
      return all;
    });
    for (const message of found.messages)
      if (message.status === "done") saved.current.add(message.external_id);
    // The answer came by another way than the request that sent it.
    if (onItsWay.current && saved.current.has(onItsWay.current)) {
      onItsWay.current = null;
      setPending(null);
    }
  }, []);

  const signedOut = useCallback(() => {
    lastSeq.current = 0;
    signedIn.current = false;
    saved.current.clear();
    seen.current = null;
    onItsWay.current = null;
    setMessages([]);
    setOrders({});
    setOrderCount(0);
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
      if (error instanceof ApiError && error.status === OTHER_CHAT) return;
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
      setDraft(say.slice(0, LONGEST));
      history.replaceState(null, "", "/");
    }
  }, [refresh]);

  // Another tab signed in or out, and every tab shares one chat.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (!isChatKey(event.key)) return;
      signedOut();
      void refresh();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [refresh, signedOut]);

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

  // Turning a tablet can make room for the panel, and the sheet would stay over it.
  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const changed = () => wide.matches && setSheet(false);
    wide.addEventListener("change", changed);
    return () => wide.removeEventListener("change", changed);
  }, []);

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
    onItsWay.current = id;
    seen.current?.add(id); // it moves in while it is being sent
    try {
      merge(
        await (file
          ? sendMedia(lastSeq.current, id, file)
          : sendMessage(lastSeq.current, id, text)),
      );
      onItsWay.current = null;
      setPending(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === OTHER_CHAT) return;
      if (saved.current.has(id)) return; // only the answer to this request was lost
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
      // Refused as it is, so it goes back in the box to change.
      if (error instanceof ApiError && error.status === 422) {
        onItsWay.current = null;
        setPending(null);
        setDraft(text);
        setProblem(error.message);
        return;
      }
      setPending({ id, text, file, error: error instanceof Error ? error.message : "Not sent." });
      void refresh(); // it may have arrived all the same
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
    if (clean.length > LONGEST) {
      setProblem("That is too long for one message. Send it in two parts.");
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

  const picked = picks(draft);
  const pick = (name: string, by: 1 | -1) =>
    setDraft((now) => {
      const lines = now.trim() ? now.trim().split("\n") : [];
      const count = picks(now).get(name) ?? 0;
      if (!count) return by > 0 ? [...lines, `${name} x 1`].join("\n") : now;
      return lines
        .flatMap((line) =>
          line.trim() !== `${name} x ${count}`
            ? [line]
            : count + by > 0
              ? [`${name} x ${count + by}`]
              : [],
        )
        .join("\n");
    });

  const write = (text?: string) => {
    if (text) setDraft((now) => (now.trim() ? `${now.trim()}\n${text}` : text));
    setSheet(false);
    requestAnimationFrame(() =>
      (signedIn.current ? input.current : document.getElementById("chat-sign-in"))?.focus(),
    );
  };

  /** Back to the box after a button went away. On a phone this would only open the keyboard. */
  const typeNext = () =>
    requestAnimationFrame(() => {
      if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
    });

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
    if (window.matchMedia(WIDE).matches) return;
    // A drawer from the side on a tablet, and from the bottom, near the thumb, on a phone.
    setSide(window.matchMedia("(min-width: 40rem)").matches ? "right" : "bottom");
    setSheet(true);
  };
  const panel = (over: boolean) => (
    <ShopPanel
      onWrite={over ? () => write() : undefined}
      onClose={over ? () => setSheet(false) : undefined}
      picked={picked}
      tab={tab}
      onTab={setTab}
      orders={Object.values(orders).sort((a, b) => b.order_no - a.order_no)}
      count={orderCount}
      onPart={pick}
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
    <div className="flex h-dvh bg-card pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b px-3 max-[22.5rem]:gap-2 sm:px-5 short:h-13">
          <Logo className="size-9 shrink-0 max-[22.5rem]:size-7" />
          <div className="min-w-0">
            <h1 className="truncate text-base leading-tight font-semibold">Parts Desk</h1>
            <p className="truncate text-[0.8125rem] text-muted-foreground max-[22.5rem]:hidden">
              Bike spare parts
            </p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 max-[22.5rem]:gap-0">
            <Button
              variant="ghost"
              onClick={() => open("parts")}
              className="px-2.5 max-[22.5rem]:px-1.5 lg:hidden pointer-coarse:h-11"
            >
              <Package className="max-sm:hidden" aria-hidden="true" />
              Parts
            </Button>
            <Button
              variant="ghost"
              onClick={() => open("orders")}
              className="px-2.5 max-[22.5rem]:px-1.5 lg:hidden pointer-coarse:h-11"
            >
              <ReceiptText className="max-sm:hidden" aria-hidden="true" />
              Orders
            </Button>
            <ThemeButton className="text-muted-foreground pointer-coarse:size-11" />
          </div>
        </header>
        {/* The pattern sits behind bubbles. Behind the plain welcome text it would be in the way. */}
        <main
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            messages.length || pending
              ? "thread"
              : "bg-linear-to-b from-(--thread) to-(--thread-end)",
          )}
        >
          {empty ? (
            <div className="scroll-fade-b scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className={cn(COLUMN, "my-auto py-5 short:py-3")}>
                <h2 className="animate-rise text-2xl leading-tight font-semibold text-balance sm:text-[1.75rem]">
                  Which parts do you need?
                </h2>
                <p className="mt-2 animate-rise [animation-delay:60ms] max-w-[34rem] text-[0.9375rem] text-pretty text-muted-foreground">
                  Say the part, the bike and how many, in Tamil, Hindi, English or a mix.{" "}
                  {can.voice && can.photos && "You can also record it or send a photo of a list."}{" "}
                  The shop checks every order before it's confirmed.
                </p>
                <ul className="mt-6 grid gap-2 sm:grid-cols-2 short:mt-3">
                  {EXAMPLES.map((example, index) => (
                    <li
                      key={example.text}
                      className="animate-rise"
                      style={{ animationDelay: `${120 + index * 50}ms` }}
                    >
                      <button
                        type="button"
                        lang={example.lang}
                        onClick={() => send(example.text)}
                        className="flex h-full min-h-12 w-full items-center rounded-xl bg-bubble px-4 py-2.5 text-left text-[0.9375rem] leading-normal shadow-card transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {example.text}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 animate-rise [animation-delay:340ms] text-[0.8125rem] text-muted-foreground">
                  This is a demo shop, so no real orders are placed.
                </p>
              </div>
            </div>
          ) : (
            <MessageScrollerProvider autoScroll>
              <MessageScroller className="flex-1">
                <MessageScrollerViewport>
                  <MessageScrollerContent
                    role="log"
                    aria-label="Chat"
                    className={cn(COLUMN, "gap-0.5 py-5 short:py-3")}
                  >
                    {!ready && <ChatLoading className="pt-4" />}
                    {messages.map((message, index) => {
                      if (message.external_id === pending?.id) return null; // shown below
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
                            <p className="mx-auto my-4 rounded-full bg-bubble px-3 py-1 text-xs font-medium text-muted-foreground shadow-bubble first:mt-auto">
                              {day}
                            </p>
                          )}
                          <MessageScrollerItem
                            messageId={String(message.seq)}
                            className={cn(first && !newDay && "mt-3.5")}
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
                              fresh={!seen.current?.has(message.external_id)}
                            />
                            {bill && (
                              <div
                                className={cn(
                                  "mt-2",
                                  !seen.current?.has(message.external_id) &&
                                    "animate-rise [animation-delay:120ms]",
                                )}
                              >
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
                                failed={Boolean(pending?.error)}
                                onPick={(option) => {
                                  send(option);
                                  typeNext();
                                }}
                              />
                            )}
                          </MessageScrollerItem>
                        </Fragment>
                      );
                    })}

                    {pending && (
                      <MessageScrollerItem messageId={pending.id} className="mt-3.5 first:mt-auto">
                        <ChatLine text={pending.text} mine read={false} fresh />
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
                          <div
                            role="status"
                            className="mt-3.5 flex origin-bottom-left animate-bubble [animation-delay:180ms]"
                          >
                            <span className="flex min-h-10 items-center gap-1.5 rounded-[1.125rem] rounded-bl-md bg-bubble px-4 text-[0.9375rem] shadow-bubble">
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
          )}

          <div
            className={cn(
              COLUMN,
              "shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-[max(1rem,env(safe-area-inset-bottom))] short:pb-[max(0.5rem,env(safe-area-inset-bottom))]",
            )}
          >
            {loadError && (
              <div
                role="alert"
                className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-bubble py-2 pr-2 pl-4 shadow-card"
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
                  typeNext();
                }}
              />
            )}
            <form
              hidden={!me}
              className="animate-rise [&[hidden]]:hidden"
              onSubmit={(event) => {
                event.preventDefault();
                send(draft);
              }}
            >
              {problem && (
                <p role="alert" className="mb-2 px-4 text-[0.8125rem] text-destructive">
                  {problem}
                </p>
              )}
              {recording && (
                <Recorder
                  onCancel={() => {
                    setRecording(false);
                    typeNext();
                  }}
                  onError={(message) => {
                    setRecording(false);
                    setProblem(message);
                  }}
                  onDone={(file) => {
                    setRecording(false);
                    typeNext();
                    void deliver(crypto.randomUUID(), "Voice note", file);
                  }}
                />
              )}
              <div
                hidden={recording}
                className="flex items-end gap-1 rounded-3xl bg-bubble p-1.5 pl-4 shadow-control transition-shadow focus-within:shadow-[0_0_0_1.5px_var(--ring)] [&[hidden]]:hidden"
              >
                <textarea
                  ref={input}
                  value={draft}
                  rows={1}
                  maxLength={LONGEST}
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
                  className="field-sizing-content max-h-[min(12rem,30dvh)] min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base pointer-coarse:min-h-11 pointer-coarse:py-2.5 leading-6 outline-none placeholder:text-muted-foreground"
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
                      className="rounded-full pointer-coarse:size-11"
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
                    className="rounded-full disabled:opacity-30 pointer-coarse:size-11"
                    onClick={() => {
                      setProblem(null);
                      if (navigator.mediaDevices && "MediaRecorder" in window) setRecording(true);
                      else setProblem("This browser can't record. Type your message instead.");
                    }}
                  >
                    <Mic className="size-4.5 animate-count" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="icon"
                    aria-label="Send"
                    disabled={!draft.trim() || pending !== null}
                    className="rounded-full disabled:opacity-30 pointer-coarse:size-11"
                  >
                    <ArrowUp className="size-4.5 animate-count" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </form>
          </div>
        </main>
      </div>
      <aside
        aria-label="Parts and orders"
        className="hidden min-h-0 w-[clamp(20rem,30vw,27rem)] shrink-0 flex-col border-l lg:flex"
      >
        {panel(false)}
      </aside>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent
          side={side}
          showCloseButton={false}
          className={cn(
            "gap-0 bg-card ease-drawer data-[state=closed]:duration-300 lg:hidden",
            side === "bottom" ? "h-[88dvh] rounded-t-2xl" : "w-96 sm:max-w-[85vw]",
          )}
        >
          <SheetTitle className="sr-only">Parts and orders</SheetTitle>
          <SheetDescription className="sr-only">
            Pick a part to add it to your message, or see your orders.
          </SheetDescription>
          {panel(true)}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** The answers to a question. Tapping one sends it and locks the rest. */
function Options(props: {
  options: string[];
  chosen: string | null;
  failed: boolean;
  onPick: (option: string) => void;
}) {
  return (
    <ul className="mt-2 w-full max-w-sm animate-rise overflow-hidden rounded-2xl bg-bubble shadow-bubble [animation-delay:120ms]">
      {props.options.map((option) => (
        <li key={option} className="border-b last:border-0">
          <button
            type="button"
            disabled={props.chosen !== null}
            onClick={() => props.onPick(option)}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[0.9375rem] font-medium transition-colors outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
          >
            {option}
            {props.chosen === option && !props.failed ? (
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
    <div className="mb-2 flex animate-rise items-center gap-3 rounded-xl bg-bubble px-4 py-2 text-[0.8125rem] shadow-card">
      <p className="shrink-0 font-medium tabular-nums">Order {slip.order_no}</p>
      <p className="min-w-0 truncate text-muted-foreground">
        {done} of {slip.lines.length} {slip.lines.length === 1 ? "part" : "parts"} ready. Answer
        above to finish.
      </p>
    </div>
  );
}
