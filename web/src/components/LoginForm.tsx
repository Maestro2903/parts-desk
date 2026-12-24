"use client";

import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/api";

export function LoginForm({ to }: { to: string }) {
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [busy]);

  return (
    <form
      className="mt-8"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        if (!password.trim()) {
          setError("Enter the staff password.");
          input.current?.focus();
          return;
        }
        setBusy(true);
        setError(null);
        try {
          await signIn(password);
          // A full load, so nothing from before the sign-in is kept.
          window.location.replace(to);
        } catch (problem) {
          setError(problem instanceof Error ? problem.message : "Couldn't sign in. Try again.");
          setBusy(false);
          input.current?.select();
        }
      }}
    >
      {/* Password managers need a name to save the password under. */}
      <input type="text" name="username" autoComplete="username" defaultValue="staff" hidden />
      <label htmlFor="password" className="font-medium">
        Password
      </label>
      <div className="relative mt-1.5">
        <input
          ref={input}
          id="password"
          type={shown ? "text" : "password"}
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={password}
          aria-invalid={error !== null}
          aria-describedby={error ? "login-error" : undefined}
          onChange={(event) => {
            setPassword(event.target.value);
            setError(null);
          }}
          className="h-12 w-full rounded-lg bg-card pr-12 pl-3.5 text-base shadow-[inset_0_0_0_1px_var(--input)] transition-shadow outline-none focus:shadow-[inset_0_0_0_2px_var(--ring)] aria-invalid:shadow-[inset_0_0_0_2px_var(--destructive)]"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={shown ? "Hide password" : "Show password"}
          onClick={() => setShown((now) => !now)}
          className="absolute top-1.5 right-1.5 text-muted-foreground"
        >
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
      {error && (
        <p id="login-error" role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="mt-5 h-12 w-full text-base font-medium">
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        {busy ? "Signing in" : "Sign in"}
      </Button>
      <p role="status" className="mt-3 min-h-5 text-[0.8125rem] text-muted-foreground">
        {slow && "The server was asleep. This can take up to a minute."}
      </p>
    </form>
  );
}
