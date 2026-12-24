import { logoUrl, rupees, type BillData } from "@/lib/api";

const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
export const day = (iso: string) => date.format(new Date(iso));

/** A bill on screen. The PDF is drawn from the same details. */
export function BillPaper({ bill, status }: { bill: BillData; status?: string }) {
  const { shop, to } = bill;
  const gst = bill.tax_mode === "regular";
  return (
    <article
      aria-label={`${bill.title} ${bill.number}`}
      className="rounded-2xl bg-white p-5 text-[0.8125rem] leading-relaxed text-[#181a1b] shadow-card sm:p-7"
    >
      {bill.tax_mode === "composition" && (
        <p className="mb-3 text-center text-xs text-[#5d6464]">
          Composition taxable person, not eligible to collect tax on supplies
        </p>
      )}
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 gap-4">
          {shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl(shop.logo)}
              alt=""
              className="h-16 max-w-28 shrink-0 object-contain object-left-top"
            />
          )}
          <div className="min-w-0">
            <p className="text-lg leading-tight font-semibold wrap-anywhere">{shop.name}</p>
            <p className="mt-0.5 whitespace-pre-line text-[#5d6464]">{shop.address}</p>
            <p className="text-[#5d6464]">{[shop.phone, shop.email].filter(Boolean).join(", ")}</p>
            {shop.gstin && <p className="text-[#5d6464]">GSTIN {shop.gstin}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 tabular-nums">
          <dt className="col-span-2 mb-1 text-lg leading-tight font-semibold">{bill.title}</dt>
          {[
            ["No.", bill.number],
            ["Date", day(bill.date)],
            ["Order", String(bill.order_no)],
            ...(bill.against ? [["Against", bill.against.number]] : []),
            ...(status ? [["Payment", status]] : []),
          ].map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-[#5d6464]">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <section className="mt-5 border-t border-[#d6dbda] pt-4">
        <h3 className="text-[#5d6464]">Billed to</h3>
        <p className="font-medium wrap-anywhere">{to.name}</p>
        {[to.address, to.phone, to.gstin && `GSTIN ${to.gstin}`].filter(Boolean).map((line) => (
          <p key={line} className="whitespace-pre-line text-[#5d6464]">
            {line}
          </p>
        ))}
        {gst && (
          <p className="text-[#5d6464]">
            Place of supply: {to.state} ({to.state_code})
          </p>
        )}
      </section>

      <table className="mt-5 w-full tabular-nums">
        <thead className="text-left text-[#5d6464]">
          <tr className="border-b border-[#d6dbda] [&>th]:pb-1.5 [&>th]:font-medium">
            <th scope="col">Part</th>
            <th scope="col" className="px-3 text-right">
              Qty
            </th>
            <th scope="col" className="text-right">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((line, index) => (
            <tr key={index} className="border-b border-[#e8ebea] align-top [&>td]:py-2">
              <td>
                <span className="block font-medium wrap-anywhere">{line.name}</span>
                <span className="text-[#5d6464]">
                  {rupees(line.price_paise)} each
                  {line.hsn && `, HSN ${line.hsn}`}
                  {line.rate !== undefined && `, GST ${line.rate}%`}
                  {Boolean(line.discount_paise) &&
                    `, less ${rupees(line.discount_paise!)} discount`}
                </span>
              </td>
              <td className="px-3 text-right whitespace-nowrap">
                {line.qty} {line.unit}
              </td>
              <td className="text-right font-medium">{rupees(line.total_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="mt-3 ml-auto grid w-full max-w-64 grid-cols-[1fr_auto] gap-x-6 gap-y-0.5 tabular-nums">
        {gst &&
          (
            [
              ["Before tax", bill.taxable],
              ...(bill.igst
                ? [["IGST", bill.igst]]
                : [
                    ["CGST", bill.cgst],
                    ["SGST", bill.sgst],
                  ]),
            ] as [string, number][]
          ).map(([label, amount]) => (
            <div key={label} className="contents">
              <dt className="text-[#5d6464]">{label}</dt>
              <dd className="text-right">{rupees(amount)}</dd>
            </div>
          ))}
        <dt className="pt-1 text-base font-semibold">Total</dt>
        <dd className="pt-1 text-right text-base font-semibold">{rupees(bill.total_paise)}</dd>
      </dl>

      {(shop.footer || gst) && (
        <footer className="mt-5 text-[#5d6464]">
          {shop.footer && <p className="wrap-anywhere whitespace-pre-line">{shop.footer}</p>}
          {gst && <p>Prices include GST. Tax payable on reverse charge: No.</p>}
        </footer>
      )}
    </article>
  );
}
