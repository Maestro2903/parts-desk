import { HsnPicker } from "@/components/shop/HsnPicker";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { shrink } from "@/components/PartPhoto";
import { PhotoField } from "@/components/shop/PhotoField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  addPart,
  savePhoto,
  updatePart,
  type Category,
  type Part,
  type PartDetail,
} from "@/lib/api";

export const field =
  "h-10 w-full rounded-lg bg-muted px-3 text-base font-normal outline-none placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";

// The bikes the matcher knows. The server refuses any other.
const BIKES = [
  "Activa 6G",
  "Shine 125",
  "Splendor Plus",
  "HF Deluxe",
  "Pulsar 150",
  "Pulsar NS200",
  "Jupiter 110",
  "XL100",
  "Access 125",
  "Classic 350",
];
const UNITS = ["piece", "set", "pair", "bottle", "kit"];

/** Adds a part, or edits every detail of one. */
export function PartForm(props: {
  open: boolean;
  editing?: PartDetail;
  onClose: () => void;
  onSaved: (part: Part) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle className="text-lg wrap-anywhere">
            {props.editing ? `Edit ${props.editing.part.name}` : "Add a part"}
          </DialogTitle>
          <DialogDescription>
            {props.editing
              ? `Number ${props.editing.part.sku}. The number stays the same, so old orders still match.`
              : "Customers can order it as soon as it's saved."}
          </DialogDescription>
        </DialogHeader>
        <Form {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Form(props: { editing?: PartDetail; onClose: () => void; onSaved: (part: Part) => void }) {
  const old = props.editing?.part;
  const [category, setCategory] = useState<Category>(old?.category ?? "brakes");
  const [unit, setUnit] = useState(old?.unit ?? "piece");
  const [rate, setRate] = useState(old?.gst_rate == null ? "usual" : String(old.gst_rate));
  const [hsn, setHsn] = useState(old?.hsn ?? "");
  const [bikes, setBikes] = useState<string[]>(props.editing?.vehicles ?? []);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  const submit = async (form: FormData) => {
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const paise = (name: string) => Math.round(Number(text(name)) * 100);
    const details = {
      name: text("name"),
      brand: text("brand"),
      category,
      unit,
      price_paise: paise("price"),
      cost_paise: text("cost") ? paise("cost") : null,
      min_stock: Number(text("min")),
      location: text("location"),
      notes: text("notes"),
      hsn: hsn || null,
      gst_rate: rate === "usual" ? null : Number(rate),
      vehicles: bikes,
    };
    setBusy(true);
    setError(null);
    try {
      if (old) {
        // Only what was changed here, so a price someone else just set stays.
        const before: Record<string, unknown> = { ...old, vehicles: props.editing?.vehicles };
        const same = (a: unknown, b: unknown) =>
          Array.isArray(a) && Array.isArray(b)
            ? [...a].sort().join() === [...b].sort().join()
            : (a ?? "") === (b ?? "");
        const changes = Object.fromEntries(
          Object.entries(details).filter(([key, value]) => !same(value, before[key])),
        );
        return props.onSaved(await updatePart(old.id, changes));
      }
      let part = await addPart({
        ...details,
        stock_qty: Number(text("stock")),
        names: text("names")
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name.length > 1),
      });
      if (photo) {
        // The part is saved by now, so a failed photo must not look like a failed part.
        part = await savePhoto(part.id, photo.blob).catch(() => {
          toast.error("The part was added, but its photo wasn't. Add it from the part.");
          return part;
        });
      }
      props.onSaved(part);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Not saved. Try again.");
      setBusy(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      <div className="scrollbar-thin grid min-h-0 gap-4 overflow-y-auto px-6 py-5">
        {!old && (
          <PhotoField
            className="h-32"
            src={photo?.url ?? null}
            alt="The photo you chose"
            onRemove={() => setPhoto(null)}
            onPick={(file) => {
              setError(null);
              shrink(file).then(
                (blob) => setPhoto({ blob, url: URL.createObjectURL(blob) }),
                (problem: Error) => setError(problem.message),
              );
            }}
          />
        )}
        <Label text="Part name">
          <input
            name="name"
            required
            minLength={2}
            maxLength={old ? 90 : 60}
            defaultValue={old?.name}
            placeholder="Mud Flap"
            className={field}
          />
        </Label>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
          <Label text="Brand">
            <input
              name="brand"
              required
              minLength={2}
              maxLength={60}
              defaultValue={old?.brand ?? "Shop"}
              className={field}
            />
          </Label>
          <Pick
            id="part-category"
            text="Category"
            value={category}
            onChange={(value) => setCategory(value as Category)}
            options={CATEGORY_IDS.map((id) => [id, CATEGORIES[id].label])}
          />
          <Label text="Price in rupees">
            <input
              name="price"
              type="number"
              required
              min={1}
              max={100000}
              step="0.01"
              defaultValue={old && old.price_paise / 100}
              className={field}
            />
          </Label>
          <Label text="Cost in rupees" hint="Optional. Only staff see it.">
            <input
              name="cost"
              type="number"
              min={0}
              max={100000}
              step="0.01"
              defaultValue={old?.cost_paise == null ? undefined : old.cost_paise / 100}
              className={field}
            />
          </Label>
          {!old && (
            <Label text="Count in stock">
              <input
                name="stock"
                type="number"
                required
                min={0}
                max={99999}
                step={1}
                className={field}
              />
            </Label>
          )}
          <Label text="Low when at or below">
            <input
              name="min"
              type="number"
              required
              min={0}
              max={99999}
              step={1}
              defaultValue={old?.min_stock ?? 3}
              className={field}
            />
          </Label>
          <Pick
            id="part-unit"
            text="Sold by the"
            value={unit}
            onChange={setUnit}
            options={UNITS.map((name) => [name, name[0].toUpperCase() + name.slice(1)])}
          />
          <Label text="Shelf">
            <input
              name="location"
              maxLength={40}
              defaultValue={old?.location}
              placeholder="Rack B2"
              className={field}
            />
          </Label>
          <div className="grid gap-1.5 font-medium">
            <span>HSN code</span>
            <HsnPicker
              label="HSN code"
              value={hsn}
              empty="Same as Bill setup"
              clear="Same as Bill setup"
              start={hsn ? "" : old?.name.split(" - ")[0]}
              onPick={setHsn}
            />
          </div>
          <Pick
            id="part-rate"
            text="GST rate"
            value={rate}
            onChange={setRate}
            options={[
              ["usual", "Same as Bill setup"],
              ...["0", "5", "18", "40"].map((n) => [n, `${n}%`]),
            ]}
          />
        </div>
        <fieldset>
          <legend className="font-medium">Bikes it fits</legend>
          <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
            {bikes.length ? `${bikes.length} chosen` : "None chosen means it fits any bike."}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {BIKES.map((name) => {
              const on = bikes.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setBikes(on ? bikes.filter((bike) => bike !== name) : [...bikes, name])
                  }
                  className={cn(
                    "h-8 rounded-full px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    on &&
                      "bg-primary text-primary-foreground shadow-none hover:text-primary-foreground",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </fieldset>
        {!old && (
          <Label
            text="Other names customers use"
            hint="Optional, in any language. Put commas between them."
          >
            <input name="names" placeholder="சேறு தடுப்பு, splash guard" className={field} />
          </Label>
        )}
        <Label text="Notes" hint="Optional. Only staff see them.">
          <textarea
            name="notes"
            maxLength={500}
            rows={2}
            defaultValue={old?.notes}
            className={cn(field, "h-auto resize-y py-2")}
          />
        </Label>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t px-6 py-3">
        {error && (
          <p role="alert" className="mr-auto text-destructive">
            {error}
          </p>
        )}
        <Button type="button" variant="outline" onClick={props.onClose}>
          Close
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving" : old ? "Save changes" : "Add part"}
        </Button>
      </div>
    </form>
  );
}

function Label(props: { text: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid content-start gap-1.5 font-medium">
      {props.text}
      {props.children}
      {props.hint && (
        <span className="text-[0.8125rem] font-normal text-muted-foreground">{props.hint}</span>
      )}
    </label>
  );
}

function Pick(props: {
  id: string;
  text: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
}) {
  return (
    <div className="grid content-start gap-1.5 font-medium">
      <span id={props.id}>{props.text}</span>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger aria-labelledby={props.id} className="h-10! w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map(([id, label]) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
