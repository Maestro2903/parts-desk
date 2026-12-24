"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { PanelLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { PasswordField } from "@/components/PasswordField";
import { field } from "@/components/shop/PartForm";
import { ROLES } from "@/components/shop/roles";
import { Button } from "@/components/ui/button";
import { changeMe, changePassword, type Me } from "@/lib/api";

const says = (error: unknown) => (error instanceof Error ? error.message : "Not saved. Try again.");

export function AccountPage() {
  const { me } = useApp();
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Your account" />
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-lg space-y-10 px-4 py-8 sm:px-6">
          {me ? <About me={me} /> : <PanelLoading label="Loading your account" rows={2} />}
          <Password login={me?.login ?? ""} />
        </div>
      </main>
    </div>
  );
}

function About({ me }: { me: Me }) {
  const { reloadMe } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me.owner) {
    return (
      <section aria-label="About you">
        <h2 className="text-xl font-semibold">{me.name}</h2>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-muted-foreground">Login ID</dt>
          <dd className="font-medium">{me.login}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>
            <span className="font-medium">{ROLES[me.role].label}</span>
            <span className="block text-muted-foreground">{ROLES[me.role].does}</span>
          </dd>
        </dl>
        <p className="mt-4 text-[0.8125rem] text-muted-foreground">
          Only the owner can change your name, login ID or role.
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="about">
      <h2 id="about" className="text-xl font-semibold">
        Your details
      </h2>
      <form
        className="mt-4 space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setBusy(true);
          setError(null);
          try {
            await changeMe(String(form.get("name")).trim(), String(form.get("login")).trim());
            reloadMe();
            toast.success("Saved");
          } catch (problem) {
            setError(says(problem));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="grid gap-1.5 font-medium">
          Name
          <input
            name="name"
            required
            minLength={2}
            maxLength={40}
            defaultValue={me.name}
            className={field}
          />
        </label>
        <LoginId value={me.login} />
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" variant="outline" disabled={busy} className="h-10">
          Save details
        </Button>
      </form>
    </section>
  );
}

export function LoginId({ value }: { value?: string }) {
  return (
    <label className="grid gap-1.5 font-medium">
      Login ID
      <input
        name="login"
        required
        minLength={3}
        maxLength={30}
        pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
        title="Letters, numbers, dots and dashes, without spaces"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        defaultValue={value}
        className={field}
      />
      <span className="text-[0.8125rem] font-normal text-muted-foreground">
        Typed when signing in. Letters and numbers, without spaces.
      </span>
    </label>
  );
}

function Password({ login }: { login: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-labelledby="password-title">
      <h2 id="password-title" className="text-xl font-semibold">
        Change your password
      </h2>
      <form
        className="mt-4 space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const box = event.currentTarget;
          const form = new FormData(box);
          const text = (name: string) => String(form.get(name)).trim();
          if (text("next").length < 8) return setError("Use at least 8 characters.");
          if (text("next") !== text("again")) return setError("The new passwords don't match.");
          setBusy(true);
          setError(null);
          try {
            await changePassword(text("old"), text("next"));
            box.reset();
            toast.success("Password changed. Other devices are signed out.");
          } catch (problem) {
            setError(says(problem));
          } finally {
            setBusy(false);
          }
        }}
      >
        {/* So a password manager updates the right entry. */}
        <input name="username" autoComplete="username" value={login} readOnly hidden />
        {(
          [
            ["old", "Password now", "current-password"],
            ["next", "New password", "new-password"],
            ["again", "New password again", "new-password"],
          ] as const
        ).map(([name, label, complete]) => (
          <div key={name} className="grid gap-1.5">
            <label htmlFor={`password-${name}`} className="font-medium">
              {label}
            </label>
            <PasswordField
              id={`password-${name}`}
              name={name}
              required
              maxLength={200}
              autoComplete={complete}
              className={field}
            />
          </div>
        ))}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy} className="h-10">
          Change password
        </Button>
      </form>
    </section>
  );
}
