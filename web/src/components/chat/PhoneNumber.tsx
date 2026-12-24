import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const box =
  "h-11 w-full min-w-0 rounded-lg bg-card px-3.5 text-base font-normal shadow-control outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Saves the number, and keeps the form open with the reason when it can't. */
function useSave(save: (phone: string, name: string) => Promise<void>, done?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy,
    error,
    submit: async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const phone = String(form.get("phone") ?? "").trim();
      if (!phone) return setError("Enter your phone number.");
      setBusy(true);
      setError(null);
      try {
        await save(phone, String(form.get("name") ?? "").trim());
        done?.();
      } catch (problem) {
        setError(problem instanceof Error ? problem.message : "Not saved. Try again.");
      } finally {
        setBusy(false);
      }
    },
  };
}

/** Takes the place of the message box until the shop has a number to call. */
export function AskPhone(props: {
  /** Something is waiting to be sent once they have answered. */
  waiting: boolean;
  onSave: (phone: string, name: string) => Promise<void>;
}) {
  const id = useId();
  const { busy, error, submit } = useSave(props.onSave);
  return (
    <form
      noValidate
      onSubmit={submit}
      className="shrink-0 border-t bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto max-w-3xl">
        <h2 className="font-semibold">
          {props.waiting ? "Enter your number to send it" : "Your phone number, to start"}
        </h2>
        <p className="text-[0.8125rem] text-muted-foreground">
          The shop calls it only about your orders.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input
            id="chat-phone"
            name="phone"
            type="tel"
            aria-label="Your phone number"
            placeholder="Phone number"
            autoComplete="tel"
            required
            maxLength={30}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className={box}
          />
          <input
            name="name"
            aria-label="Your name"
            placeholder="Name (optional)"
            autoComplete="name"
            maxLength={60}
            className={box}
          />
          <Button type="submit" disabled={busy} className="h-11 px-6">
            {props.waiting ? "Send" : "Start"}
          </Button>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="mt-2 text-[0.8125rem] text-destructive">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

/** The number the shop has, which can be changed but not taken away. */
export function PhoneNumber(props: { phone: string; onSave: (phone: string) => Promise<void> }) {
  const id = useId();
  const [changing, setChanging] = useState(false);
  const { busy, error, submit } = useSave(props.onSave, () => setChanging(false));
  if (!changing) {
    return (
      <div className="flex items-center justify-between gap-2 pb-4">
        <p>
          <span className="text-muted-foreground">Your number: </span>
          <span className="font-medium tabular-nums">{props.phone}</span>
        </p>
        <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <form className="pb-4" noValidate onSubmit={submit}>
      <label htmlFor={id} className="font-medium">
        Your phone number
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id={id}
          name="phone"
          type="tel"
          autoComplete="tel"
          autoFocus
          defaultValue={props.phone}
          maxLength={30}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={box}
        />
        <Button type="submit" className="h-11" disabled={busy}>
          Save
        </Button>
        <Button type="button" variant="ghost" className="h-11" onClick={() => setChanging(false)}>
          Cancel
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[0.8125rem] text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
