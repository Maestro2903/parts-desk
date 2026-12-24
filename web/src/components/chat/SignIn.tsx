"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, askForCode, enterCode, type SentCode } from "@/lib/api";

const box =
  "h-11 w-full min-w-0 rounded-lg bg-card px-3.5 text-base font-normal shadow-control outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive";

/** Takes the place of the message box until the customer has proved their number. */
export function SignIn(props: {
  /** Something is waiting to be sent once they are in. */
  waiting: boolean;
  onDone: () => Promise<void>;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<SentCode | null>(null);
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeBox = useRef<HTMLInputElement>(null);
  const entered = useRef(false);

  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  useEffect(() => {
    if (sent) codeBox.current?.focus();
  }, [sent]);

  const attempt = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Try again.");
      if (problem instanceof ApiError && problem.code?.startsWith("code_")) {
        setCode("");
        codeBox.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  const ask = () =>
    attempt(async () => {
      const made = await askForCode(phone.trim(), name.trim());
      entered.current = false;
      setSent(made);
      setCode("");
      setLeft(made.wait);
    });

  const enter = (typed: string) =>
    attempt(async () => {
      if (!sent) return;
      // The code works once. After that, only opening the chat can fail.
      if (!entered.current) await enterCode(sent.id, typed);
      entered.current = true;
      await props.onDone();
    });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (sent) {
      if (code.length === 6) void enter(code);
      else setError("Enter all 6 digits.");
      return;
    }
    if (!name.trim()) return setError("Enter your name.");
    if (!phone.trim()) return setError("Enter your phone number.");
    void ask();
  };

  const bad = { "aria-describedby": error ? `${id}-error` : undefined };
  return (
    <form
      noValidate
      onSubmit={submit}
      className="rounded-2xl bg-bubble p-4 shadow-card short:py-2.5"
    >
      <div key={sent ? "code" : "phone"} className="animate-in duration-300 fade-in-0">
        <h2 className="font-semibold">
          {sent ? "Enter your code" : props.waiting ? "Sign in to send it" : "Sign in to order"}
        </h2>
        {sent ? (
          <p className="text-[0.8125rem] text-muted-foreground">
            {sent.shown_code ? (
              <>
                This demo doesn't send texts. Your code is{" "}
                <span className="font-semibold text-foreground tabular-nums">
                  {sent.shown_code}
                </span>
              </>
            ) : (
              <>
                We sent 6 digits to <span className="tabular-nums">{sent.phone}</span>
              </>
            )}
          </p>
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground short:hidden">
            We check your number with a code. The shop calls it only about your orders.
          </p>
        )}
        {sent ? (
          <>
            <div className="mt-3 flex gap-2">
              <input
                ref={codeBox}
                id="chat-sign-in"
                aria-label="6-digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6 digits"
                value={code}
                onChange={(event) => {
                  const typed = event.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(typed);
                  setError(null);
                  if (typed.length === 6 && typed !== code) void enter(typed);
                }}
                readOnly={busy}
                aria-invalid={error ? true : undefined}
                {...bad}
                className={`${box} tabular-nums sm:max-w-56`}
              />
              <Button type="submit" disabled={busy} className="h-11 px-6">
                {busy ? "Checking" : "Sign in"}
              </Button>
            </div>
            <div className="mt-2 -ml-2.5 flex flex-wrap items-center">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || left > 0}
                onClick={() => void ask()}
              >
                <span className="tabular-nums">
                  {left > 0 ? `New code in ${left} s` : "Get a new code"}
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setSent(null);
                  setError(null);
                }}
              >
                Change number
              </Button>
            </div>
          </>
        ) : (
          <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto] short:mt-1.5">
            <label className="grid gap-1 font-medium">
              Name
              <input
                id="chat-sign-in"
                autoComplete="name"
                required
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-invalid={error && !name.trim() ? true : undefined}
                {...bad}
                className={box}
              />
            </label>
            <label className="grid gap-1 font-medium">
              Phone number
              <input
                type="tel"
                autoComplete="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                aria-invalid={error && name.trim() ? true : undefined}
                {...bad}
                className={box}
              />
            </label>
            <Button type="submit" disabled={busy} className="h-11 px-6 max-sm:col-span-2">
              {busy ? "Sending" : "Get code"}
            </Button>
          </div>
        )}
        {error && (
          <p id={`${id}-error`} role="alert" className="mt-2 text-[0.8125rem] text-destructive">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
