import { cn } from "cn";
import { exact, logoUrl, units, type BillData } from "@/lib/api";

const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
export const day = (iso: string) => date.format(new Date(iso));

const soft = "text-[#5d6464]";

/**
 * A bill on screen, white in dark mode too. With room it is an A4 page, and on a phone a card that
 * needs no zooming. The PDF is drawn from the same details.
 */
export function BillPaper(props: {
  bill: BillData;
  status?: string;
  /** Set when only a part of it is paid. */
  owed?: { paid: number; due: number };
}) {
  const { bill, status, owed } = props;
  const { shop, to } = bill;
  const gst = bill.tax_mode === "regular";
  const rates = new Set(bill.lines.map((line) => line.rate));
  const rate = gst && rates.size === 1 ? bill.lines[0].rate! : null;
  const tax = (name: string, share: number) =>
    rate === null ? name : `${name} ${+(rate * share).toFixed(3)}%`;
  const totals: [string, number][] = gst
    ? [
        ["Before tax", bill.taxable ?? 0],
        ...(bill.igst
          ? ([[tax("IGST", 1), bill.igst]] as [string, number][])
          : ([
              [tax("CGST", 0.5), bill.cgst ?? 0],
              [tax("SGST", 0.5), bill.sgst ?? 0],
            ] as [string, number][])),
      ]
    : [];
  return (
    <article
      aria-label={`${bill.title} ${bill.number}`}
      className="@container mx-auto w-full max-w-[210mm] text-[0.8125rem] leading-relaxed text-[#181a1b] tabular-nums"
    >
      {/* 141.43% of the width is the height of A4. A long bill grows past it. */}
      <div className="flex flex-col rounded-2xl bg-white p-5 shadow-card @lg:min-h-[141.43cqw] @lg:rounded-[3px] @lg:p-[7.5cqw] print:min-h-0! print:rounded-none print:p-0! print:shadow-none">
        {bill.tax_mode === "composition" && (
          <p className={cn("mb-4 text-center text-xs", soft)}>
            Composition taxable person, not eligible to collect tax on supplies
          </p>
        )}
        <header className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h2 className="text-xl leading-tight font-semibold tracking-tight @lg:text-2xl">
              {bill.title}
            </h2>
            <p className={cn("mt-1 text-sm wrap-anywhere", soft)}>{bill.number}</p>
          </div>
          {shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl(shop.logo)}
              alt=""
              className="h-10 max-w-36 shrink-0 object-contain object-right-top @lg:h-14 @lg:max-w-52"
            />
          )}
        </header>

        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
          {[
            ["Date", day(bill.date)],
            ["Order", String(bill.order_no)],
            ...(bill.against ? [["For bill", bill.against.number]] : []),
            ...(status ? [["Payment", status]] : []),
          ].map(([label, value]) => (
            <div key={label}>
              <dt className={soft}>{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-5 grid gap-x-6 gap-y-4 border-t border-[#d6dbda] pt-5 @3xs:grid-cols-2">
          <Party
            label="From"
            name={shop.name}
            lines={[shop.address, shop.phone, shop.email, shop.gstin && `GSTIN ${shop.gstin}`]}
          />
          <Party
            label="Billed to"
            name={to.name}
            lines={[
              to.address,
              to.phone,
              to.gstin && `GSTIN ${to.gstin}`,
              gst && `Place of supply: ${to.state} (${to.state_code})`,
            ]}
          />
        </div>

        <table className="mt-6 w-full">
          <thead className={cn("text-left", soft)}>
            <tr className="border-b border-[#181a1b] *:pb-2 *:font-medium">
              <th scope="col">Part</th>
              {bill.tax_mode !== "none" && (
                <th scope="col" className="hidden pl-4 @lg:table-cell">
                  HSN
                </th>
              )}
              <th scope="col" className="hidden pl-4 text-right @lg:table-cell">
                Qty
              </th>
              <th scope="col" className="hidden pl-4 text-right @lg:table-cell">
                Price
              </th>
              {gst && (
                <th scope="col" className="hidden pl-4 text-right @lg:table-cell">
                  GST
                </th>
              )}
              <th scope="col" className="pl-4 text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line, index) => (
              <tr key={index} className="border-b border-[#e4e8e7] align-top *:py-2.5">
                <td>
                  <span className="block font-medium wrap-anywhere">{line.name}</span>
                  {/* On a phone the columns become two short lines under the name. */}
                  <span className={cn("block @lg:hidden", soft)}>
                    {units(line.qty, line.unit)} at {exact(line.price_paise)}
                  </span>
                  {line.hsn && (
                    <span className={cn("block @lg:hidden", soft)}>
                      HSN {line.hsn}
                      {line.rate !== undefined && `, GST ${line.rate}%`}
                    </span>
                  )}
                  {Boolean(line.discount_paise) && (
                    <span className={cn("block", soft)}>
                      {exact(line.discount_paise!)} discount taken off
                    </span>
                  )}
                </td>
                {bill.tax_mode !== "none" && (
                  <td className="hidden pl-4 @lg:table-cell">{line.hsn}</td>
                )}
                <td className="hidden pl-4 text-right whitespace-nowrap @lg:table-cell">
                  {units(line.qty, line.unit)}
                </td>
                <td className="hidden pl-4 text-right @lg:table-cell">{exact(line.price_paise)}</td>
                {gst && <td className="hidden pl-4 text-right @lg:table-cell">{line.rate}%</td>}
                <td className="pl-4 text-right font-medium">{exact(line.total_paise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 grid gap-x-8 gap-y-4 @lg:grid-cols-[1fr_17rem]">
          <dl className="space-y-1.5 @lg:order-last">
            {totals.map(([label, amount]) => (
              <Sum key={label} label={label} amount={amount} />
            ))}
            <div
              className={cn(
                "flex items-baseline justify-between gap-6 text-base font-semibold",
                gst && "border-t border-[#d6dbda] pt-2.5",
              )}
            >
              <dt>Total</dt>
              <dd className="text-lg">{exact(bill.total_paise)}</dd>
            </div>
            {owed && (
              <>
                <Sum label="Paid so far" amount={owed.paid} />
                <Sum label="Left to pay" amount={owed.due} strong />
              </>
            )}
          </dl>
          {bill.words && (
            <p className="max-w-xs">
              <span className={cn("block", soft)}>Total in words</span>
              {bill.words}
            </p>
          )}
        </div>

        {(shop.footer || bill.tax_mode !== "none") && (
          <footer className="mt-auto pt-6">
            <div className="flex items-end justify-between gap-8 border-t border-[#e4e8e7] pt-4">
              <div className={cn("min-w-0 self-start", soft)}>
                {shop.footer && <p className="wrap-anywhere whitespace-pre-line">{shop.footer}</p>}
                {gst && <p>Prices include GST. Tax payable on reverse charge: No.</p>}
              </div>
              {bill.tax_mode !== "none" && (
                <div className="hidden shrink-0 text-right @lg:block">
                  <p className="max-w-56 font-medium wrap-anywhere">For {shop.name}</p>
                  <p className={cn("mt-12", soft)}>Authorised signatory</p>
                </div>
              )}
            </div>
          </footer>
        )}
      </div>
    </article>
  );
}

function Party(props: { label: string; name: string; lines: (string | false)[] }) {
  return (
    <section className="min-w-0 wrap-anywhere">
      <h3 className={soft}>{props.label}</h3>
      <p className="font-medium">{props.name}</p>
      {props.lines.filter(Boolean).map((line, index) => (
        <p key={index} className={cn("whitespace-pre-line", soft)}>
          {line}
        </p>
      ))}
    </section>
  );
}

function Sum(props: { label: string; amount: number; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-6", props.strong && "font-semibold")}>
      <dt className={props.strong ? undefined : soft}>{props.label}</dt>
      <dd>{exact(props.amount)}</dd>
    </div>
  );
}
