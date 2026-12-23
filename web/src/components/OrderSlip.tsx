import { cn } from "cn";
import { rupees, type Slip } from "@/lib/api";

const NOTE: Record<Slip["status"], string> = {
  collecting: "Answer the question in the chat to finish this order.",
  awaiting_approval: "With the shop. Nothing is confirmed until they approve it.",
  confirmed: "Approved by the shop.",
  rejected: "The shop couldn't take this order.",
  cancelled: "This order was cancelled.",
};

const BLANK_ROWS = 4;

export function OrderSlip({ slip, children }: { slip: Slip | null; children?: React.ReactNode }) {
  const lines = slip?.lines ?? [];
  const settled = lines.filter((line) => line.settled);
  const total = settled.reduce((sum, line) => sum + (line.line_total_paise ?? 0), 0);
  const blanks = Math.max(0, BLANK_ROWS - lines.length);
  const stamp =
    slip?.status === "confirmed" ? "Confirmed" : slip?.status === "rejected" ? "Declined" : null;

  return (
    <section aria-label="Order slip" className="sheet px-5 pt-6 pb-5 text-ink">
      <header className="flex items-baseline justify-between gap-4">
        <h2 className="text-xl font-bold">Order slip</h2>
        <p className="text-xl font-bold text-serial tabular-nums">
          {slip ? `No. ${slip.order_no}` : "No."}
        </p>
      </header>

      <table className="mt-3 w-full border-collapse text-left text-[0.9375rem] leading-snug">
        <thead>
          <tr className="border-y border-rule text-sm">
            <th scope="col" className="w-10 py-1.5 font-semibold">
              Qty
            </th>
            <th scope="col" className="py-1.5 font-semibold">
              Part
            </th>
            <th scope="col" className="w-16 py-1.5 text-right font-semibold">
              Rate
            </th>
            <th scope="col" className="w-20 py-1.5 text-right font-semibold">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={`${line.id}${line.name}`} className="border-b border-rule align-top">
              <td className="py-2 tabular-nums">{line.qty ?? "?"}</td>
              <td className="py-2 pr-2">
                <span className="write-in block wrap-anywhere">{line.name}</span>
              </td>
              {line.settled ? (
                <>
                  <td className="py-2 text-right tabular-nums">
                    {rupees(line.unit_price_paise ?? 0)}
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums">
                    {rupees(line.line_total_paise ?? 0)}
                  </td>
                </>
              ) : (
                <td colSpan={2} className="py-2 text-right">
                  {line.short
                    ? "Not enough stock"
                    : slip?.status === "collecting"
                      ? "Waiting for you"
                      : "Shop will check"}
                </td>
              )}
            </tr>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <tr key={`blank-${i}`} aria-hidden="true" className="h-9 border-b border-rule">
              <td colSpan={4} />
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-lg font-bold">
            <th scope="row" colSpan={2} className="pt-3">
              {settled.length < lines.length ? "Total so far" : "Total"}
            </th>
            <td colSpan={2} className="pt-3 text-right tabular-nums">
              {total ? rupees(total) : ""}
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="mt-3 flex min-h-12 items-center justify-between gap-4">
        <p className="max-w-[34ch] text-[0.9375rem] leading-snug" aria-live="polite">
          {slip ? NOTE[slip.status] : "Your order is written here as you chat."}
        </p>
        {stamp && (
          <p
            className={cn(
              "stamp shrink-0 border-[3px] px-3 py-0.5 text-xl font-bold",
              stamp === "Confirmed" ? "border-primary text-primary" : "border-serial text-serial",
            )}
          >
            {stamp}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}
