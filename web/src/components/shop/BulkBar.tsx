import { useState } from "react";
import { toast } from "sonner";
import { field } from "@/components/shop/PartForm";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { changeParts } from "@/lib/api";

/** One change for every ticked part. It sits over the list, so ticking never moves the rows. */
export function BulkBar(props: {
  ids: string[];
  archived: boolean;
  onDone: () => void;
  onClear: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const many = `${props.ids.length} ${props.ids.length === 1 ? "part" : "parts"}`;
  const run = async (change: Parameters<typeof changeParts>[1], done: string, undo?: boolean) => {
    setBusy(true);
    try {
      await changeParts(props.ids, change);
      toast.success(`${many} ${done}`, {
        action: undo
          ? {
              label: "Undo",
              onClick: () =>
                changeParts(props.ids, { active: !change.active }).then(props.onDone, () =>
                  toast.error("Couldn't undo that."),
                ),
            }
          : undefined,
      });
      props.onDone();
    } catch (problem) {
      toast.error(problem instanceof Error ? problem.message : "Not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="region"
      aria-label="Change the ticked parts"
      className="absolute bottom-16 animate-rise left-1/2 z-20 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-xl bg-popover p-2 shadow-flyout"
    >
      <p className="px-2 font-medium tabular-nums" aria-live="polite">
        {many} ticked
      </p>
      {props.archived ? (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void run({ active: true }, "put back", true)}
        >
          Put back in the shop
        </Button>
      ) : (
        <>
          <Ask
            button="Change price"
            label="Percent up or down"
            hint="Use -5 for 5% less. Prices are rounded to a whole rupee."
            min={-90}
            max={500}
            busy={busy}
            onSave={(value) => void run({ price_percent: value }, "repriced")}
          />
          <Ask
            button="Set low level"
            label="Low when at or below"
            min={0}
            max={99999}
            busy={busy}
            onSave={(value) => void run({ min_stock: value }, "changed")}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void run({ active: false }, "archived", true)}
          >
            Archive
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" onClick={props.onClear} className="text-muted-foreground">
        Clear ticks
      </Button>
    </div>
  );
}

function Ask(props: {
  button: string;
  label: string;
  hint?: string;
  min: number;
  max: number;
  busy: boolean;
  onSave: (value: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" disabled={props.busy}>
          {props.button}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setOpen(false);
            props.onSave(Number(new FormData(event.currentTarget).get("value")));
          }}
        >
          <label className="grid gap-1.5 font-medium">
            {props.label}
            <input
              name="value"
              type="number"
              required
              min={props.min}
              max={props.max}
              step={1}
              className={field}
            />
          </label>
          {props.hint && (
            <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">{props.hint}</p>
          )}
          <Button type="submit" className="mt-3 w-full">
            Save
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
