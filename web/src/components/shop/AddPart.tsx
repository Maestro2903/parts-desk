import { useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { field } from "@/components/shop/PartSheet";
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
import { addPart, type Category, type Part } from "@/lib/api";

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

export function AddPart(props: {
  open: boolean;
  onClose: () => void;
  onAdded: (part: Part) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg">Add a part</DialogTitle>
          <DialogDescription>Customers can order it as soon as it's saved.</DialogDescription>
        </DialogHeader>
        <Form {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Form(props: { onClose: () => void; onAdded: (part: Part) => void }) {
  const [category, setCategory] = useState<Category>("brakes");
  const [bike, setBike] = useState("any");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? "").trim();
        setBusy(true);
        setError(null);
        try {
          props.onAdded(
            await addPart({
              name: text("name"),
              category,
              price_paise: Math.round(Number(text("price")) * 100),
              stock_qty: Number(text("stock")),
              vehicle: bike === "any" ? null : bike,
              names: text("names")
                .split(",")
                .map((name) => name.trim())
                .filter((name) => name.length > 1),
            }),
          );
        } catch (problem) {
          setError(problem instanceof Error ? problem.message : "Not saved. Try again.");
          setBusy(false);
        }
      }}
    >
      <label className="grid gap-1.5 font-medium">
        Part name
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          placeholder="Mud Flap"
          className={field}
        />
      </label>
      <div className="grid grid-cols-2 gap-4">
        <div className="grid gap-1.5 font-medium">
          <span id="new-category">Category</span>
          <Select value={category} onValueChange={(value) => setCategory(value as Category)}>
            <SelectTrigger aria-labelledby="new-category" className="h-10! w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_IDS.map((id) => (
                <SelectItem key={id} value={id}>
                  {CATEGORIES[id].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5 font-medium">
          <span id="new-bike">Fits</span>
          <Select value={bike} onValueChange={setBike}>
            <SelectTrigger aria-labelledby="new-bike" className="h-10! w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any bike</SelectItem>
              {BIKES.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="grid gap-1.5 font-medium">
          Price in rupees
          <input
            name="price"
            type="number"
            required
            min={1}
            max={100000}
            step="0.01"
            className={field}
          />
        </label>
        <label className="grid gap-1.5 font-medium">
          Count in stock
          <input
            name="stock"
            type="number"
            required
            min={0}
            max={99999}
            step={1}
            className={field}
          />
        </label>
      </div>
      <label className="grid gap-1.5 font-medium">
        Other names customers use
        <input name="names" placeholder="சேறு தடுப்பு, splash guard" className={field} />
        <span className="text-[0.8125rem] font-normal text-muted-foreground">
          Optional, in any language. Put commas between them.
        </span>
      </label>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={props.onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving" : "Add part"}
        </Button>
      </div>
    </form>
  );
}
