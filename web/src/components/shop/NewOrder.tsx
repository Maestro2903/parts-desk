import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PartPicker } from "@/components/shop/PartPicker";
import { field } from "@/components/shop/PartForm";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  free,
  inStock,
  loadCustomers,
  rupees,
  takeOrder,
  type Customer,
  type Part,
  type ShopOrder,
} from "@/lib/api";

type Line = { part: Part; qty: string };

/** An order someone gave on the phone or at the counter. */
export function NewOrder(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parts: Part[];
  onMade: (order: ShopOrder) => void;
}) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent className="w-full gap-0 border-0 p-0 shadow-flyout sm:max-w-md lg:top-2 lg:right-2 lg:bottom-2 lg:h-auto lg:rounded-xl">
        <SheetHeader className="border-b px-5 py-4 pr-12">
          <SheetTitle className="text-lg">New order</SheetTitle>
          <SheetDescription>
            For someone who called or came to the shop. You check and approve it as usual.
          </SheetDescription>
        </SheetHeader>
        <Form {...props} />
      </SheetContent>
    </Sheet>
  );
}

function Form({ parts, onMade }: { parts: Part[]; onMade: (order: ShopOrder) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [known, setKnown] = useState<Customer | null>(null);
  const [matches, setMatches] = useState<Customer[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The same form sent twice makes one order.
  const id = useRef<string>(null);

  const digits = phone.replace(/\D/g, "");
  const search = known ? "" : digits.length >= 4 ? digits : name.trim();
  useEffect(() => {
    if (search.length < 2) return setMatches([]);
    let current = true;
    const timer = setTimeout(
      () =>
        loadCustomers(search, 1, 4).then(
          (found) => current && setMatches(found.customers),
          () => {},
        ),
      250,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search]);

  // The reason goes away once they change something.
  useEffect(() => setError(null), [name, phone, known, lines]);

  const total = lines.reduce((sum, line) => sum + line.part.price_paise * Number(line.qty), 0);

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        if (!known && name.trim().length < 2) return setError("Enter the customer's name.");
        if (!known?.phone && digits.length < 10) return setError("Enter a phone number.");
        if (!lines.length) return setError("Add at least one part.");
        if (lines.some((line) => !Number(line.qty))) return setError("Enter how many of each.");
        id.current ??= crypto.randomUUID();
        setBusy(true);
        setError(null);
        try {
          onMade(
            await takeOrder({
              id: id.current,
              customer_id: known?.id ?? null,
              name: name.trim(),
              phone: known?.phone ? "" : phone,
              lines: lines.map((line) => ({ part_id: line.part.id, qty: Number(line.qty) })),
            }),
          );
        } catch (problem) {
          setError(problem instanceof Error ? problem.message : "Not saved. Try again.");
          setBusy(false);
        }
      }}
    >
      <div className="scrollbar-thin min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
        <section aria-label="Customer">
          {known ? (
            <>
              <div className="flex items-center gap-3 rounded-lg bg-muted py-2 pr-2 pl-3.5">
                <p className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{known.name}</span>
                  <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                    {known.phone ?? "No phone number"}
                  </span>
                </p>
                <Button type="button" size="sm" variant="ghost" onClick={() => setKnown(null)}>
                  Change
                </Button>
              </div>
              {!known.phone && (
                <div className="mt-4">
                  <Phone value={phone} onChange={setPhone} />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5 font-medium">
                  Name
                  <input
                    value={name}
                    maxLength={60}
                    autoComplete="off"
                    onChange={(event) => setName(event.target.value)}
                    className={field}
                  />
                </label>
                <Phone value={phone} onChange={setPhone} />
              </div>
              {matches.length > 0 && (
                <div className="mt-3">
                  <p className="text-[0.8125rem] text-muted-foreground">Ordered before</p>
                  <ul className="mt-1 divide-y rounded-lg shadow-card">
                    {matches.map((customer) => (
                      <li key={customer.id}>
                        <button
                          type="button"
                          onClick={() => setKnown(customer)}
                          className="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <span className="truncate font-medium">{customer.name}</span>
                          <span className="shrink-0 text-[0.8125rem] text-muted-foreground tabular-nums">
                            {customer.phone ?? "No phone"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>

        <section aria-label="Parts" className="rounded-xl shadow-card">
          <ul>
            {lines.map((line, index) => {
              const short = Number(line.qty) > free(line.part);
              return (
                <li
                  key={line.part.id}
                  className="flex items-center gap-3 border-b py-2.5 pr-2 pl-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="leading-snug font-medium">{line.part.name}</p>
                    <p
                      className={
                        short
                          ? "text-[0.8125rem] font-medium text-destructive tabular-nums"
                          : "text-[0.8125rem] text-muted-foreground tabular-nums"
                      }
                    >
                      {rupees(line.part.price_paise)} each, {inStock(line.part)}
                    </p>
                  </div>
                  <input
                    inputMode="numeric"
                    value={line.qty}
                    aria-label={`Quantity of ${line.part.name}`}
                    onChange={(event) => {
                      const qty = event.target.value.replace(/\D/g, "").slice(0, 4);
                      setLines((now) => now.map((old, i) => (i === index ? { ...old, qty } : old)));
                    }}
                    className="h-10 w-14 rounded-lg bg-muted text-center text-base tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${line.part.name}`}
                    onClick={() => setLines((now) => now.filter((_, i) => i !== index))}
                    className="text-muted-foreground"
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
          <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
            <PartPicker
              adding
              parts={parts.filter((part) => !lines.some((line) => line.part.id === part.id))}
              name={null}
              disabled={busy}
              onPick={(part) => setLines((now) => [...now, { part, qty: "1" }])}
            />
            {total > 0 && <p className="font-semibold tabular-nums">{rupees(total)}</p>}
          </div>
        </section>
      </div>
      <footer className="border-t px-5 py-3">
        {error && (
          <p role="alert" className="pb-2.5 text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy} className="h-11 w-full">
          Make the order
        </Button>
      </footer>
    </form>
  );
}

function Phone({ value, onChange }: { value: string; onChange: (phone: string) => void }) {
  return (
    <label className="grid gap-1.5 font-medium">
      Phone
      <input
        value={value}
        required
        maxLength={30}
        inputMode="tel"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        className={field}
      />
    </label>
  );
}
