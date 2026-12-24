import { useState } from "react";
import { toast } from "sonner";
import { field } from "@/components/shop/PartForm";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { moveStock, type MoveReason, type Part } from "@/lib/api";

const REASONS: { id: MoveReason; label: string; sign: 1 | -1 | 0 }[] = [
  { id: "delivery", label: "New delivery", sign: 1 },
  { id: "returned", label: "Customer returned", sign: 1 },
  { id: "damaged", label: "Damaged", sign: -1 },
  { id: "lost", label: "Lost or missing", sign: -1 },
  { id: "count", label: "Counted the shelf", sign: 0 },
];

/** Change stock by saying what happened, so the history explains every count. */
export function StockMove({ part, onSaved }: { part: Part; onSaved: (part: Part) => void }) {
  const [reason, setReason] = useState<MoveReason>("delivery");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { sign } = REASONS.find((item) => item.id === reason)!;
  const after = sign ? part.stock_qty + sign * Number(qty) : Number(qty);
  const ready = qty !== "" && (sign === 0 || Number(qty) > 0) && after >= 0 && after <= 99999;

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready) return;
        setBusy(true);
        try {
          const saved = await moveStock(part.id, reason, Number(qty), note);
          onSaved(saved);
          toast.success(`${saved.stock_qty} in stock now`);
          setQty("");
          setNote("");
        } catch (problem) {
          toast.error(problem instanceof Error ? problem.message : "Not saved. Try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Select value={reason} onValueChange={(value) => setReason(value as MoveReason)}>
          <SelectTrigger aria-label="What happened" className="h-10! w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REASONS.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input
          inputMode="numeric"
          aria-label={sign ? "How many" : "How many are there"}
          placeholder="How many"
          value={qty}
          onChange={(event) => setQty(event.target.value.replace(/\D/g, "").slice(0, 6))}
          className={field}
        />
      </div>
      <input
        aria-label="Note"
        placeholder="Note, such as a bill number (optional)"
        maxLength={40}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        className={`${field} mt-2`}
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[0.8125rem] text-muted-foreground tabular-nums" aria-live="polite">
          {qty === ""
            ? `${part.stock_qty} in stock now`
            : after < 0
              ? `There are only ${part.stock_qty} in stock`
              : after > 99999
                ? "99,999 is the most a part can have"
                : `${part.stock_qty} becomes ${after}`}
        </p>
        <Button type="submit" disabled={busy || !ready}>
          {busy ? "Saving" : "Save stock"}
        </Button>
      </div>
    </form>
  );
}
