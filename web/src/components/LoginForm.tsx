"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PasswordField } from "@/components/PasswordField";
import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/api";

const box =
  "h-12 w-full rounded-lg bg-card px-3.5 text-base shadow-[inset_0_0_0_1px_var(--input)] transition-shadow outline-none focus:shadow-[inset_0_0_0_2px_var(--ring)] aria-invalid:shadow-[inset_0_0_0_2px_var(--destructive)]";

export function LoginForm({ to }: { to: string }) {
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<{ text: string; at: "login" | "password" } | null>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [busy]);

  const fail = (text: string, at: "login" | "password") => {
    setError({ text, at });
    const input = form.current?.elements.namedItem(at) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  };

  return (
    <form
      ref={form}
      className="mt-8"
      noValidate
      onChange={() => setError(null)}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const typed = new FormData(event.currentTarget);
        const login = String(typed.get("login")).trim();
        const password = String(typed.get("password")).trim();
        if (!login) return fail("Enter your login ID.", "login");
        if (!password) return fail("Enter your password.", "password");
        setBusy(true);
        setError(null);
        try {
          await signIn(login, password);
          // A full load, so nothing from before the sign-in is kept.
          window.location.replace(to);
        } catch (problem) {
          setBusy(false);
          fail(
            problem instanceof Error ? problem.message : "Couldn't sign in. Try again.",
            "password",
          );
        }
      }}
    >
      <label htmlFor="login" className="font-medium">
        Login ID
      </label>
      <input
        id="login"
        name="login"
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoFocus
        maxLength={60}
        aria-invalid={error?.at === "login"}
        aria-describedby={error ? "login-error" : undefined}
        className={`${box} mt-1.5`}
      />
      <label htmlFor="password" className="mt-4 mb-1.5 block font-medium">
        Password
      </label>
      <PasswordField
        id="password"
        name="password"
        autoComplete="current-password"
        maxLength={200}
        aria-invalid={error?.at === "password"}
        aria-describedby={error ? "login-error" : undefined}
        className={box}
      />
      {error && (
        <p id="login-error" role="alert" className="mt-2 text-destructive">
          {error.text}
        </p>
      )}
      <Button type="submit" disabled={busy} className="mt-5 h-12 w-full text-base font-medium">
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        {busy ? "Signing in" : "Sign in"}
      </Button>
      <p role="status" className="mt-3 min-h-10 text-[0.8125rem] text-muted-foreground">
        {slow
          ? "The server was asleep. This can take up to a minute."
          : "Forgot it? The shop's owner can give you a new password."}
      </p>
    </form>
  );
}
