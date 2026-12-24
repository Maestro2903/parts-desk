import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

/** Lets a customer leave a number, change it or take it away. */
export function PhoneNumber(props: {
  phone: string | null;
  onSave: (phone: string) => Promise<void>;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (phone: string) => {
    setBusy(true);
    setError(null);
    try {
      await props.onSave(phone);
      setText(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };
  if (props.phone && text === null) {
    return (
      <div className="flex items-center justify-between gap-2 pb-4">
        <p>
          <span className="text-muted-foreground">Your number: </span>
          <span className="font-medium tabular-nums">{props.phone}</span>
        </p>
        <div className="flex">
          <Button size="sm" variant="ghost" onClick={() => setText(props.phone)}>
            Change
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save("")}>
            Remove
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (text?.trim()) void save(text);
      }}
    >
      <label htmlFor={id} className="font-medium">
        Your phone number
      </label>
      <p className="text-[0.8125rem] text-muted-foreground">
        Optional. The shop calls it only about your orders.
      </p>
      <div className="mt-2 flex gap-2">
        <input
          id={id}
          type="tel"
          autoComplete="tel"
          value={text ?? ""}
          maxLength={30}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setText(event.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-3 text-base shadow-control outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        />
        <Button type="submit" className="h-9" disabled={busy || !text?.trim()}>
          Save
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
