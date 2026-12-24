"use client";

import { cn } from "cn";
import { Check, Download, Loader2, Phone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddressForm, AddressLines } from "@/components/AddressForm";
import { BillPaper, day } from "@/components/BillPaper";
import { BillLoading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  checkPayment,
  exact,
  loadPayPage,
  logoUrl,
  owing,
  rupees,
  saveOwnAddress,
  sayPaid,
  startPayment,
  type PayPage as Page,
} from "@/lib/api";

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

const HOW = {
  online: "online",
  cash: "in cash",
  upi: "by UPI",
  card: "by card",
  bank: "by bank transfer",
};

const SENTENCE = {
  online: "Online",
  cash: "In cash",
  upi: "By UPI",
  card: "By card",
  bank: "By bank transfer",
};

/** Where a customer pays for one order and finds its bill afterwards. */
export function PayPage({ token }: { token: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [changing, setChanging] = useState(false);
  const [older, setOlder] = useState(false);

  const load = useCallback(() => {
    setError(null);
    loadPayPage(token).then(setPage, (failed) =>
      setError({
        text: says(failed),
        missing: failed instanceof ApiError && failed.status === 404,
      }),
    );
  }, [token]);

  useEffect(() => {
    // Back from Razorpay. Only the shop's own check with Razorpay counts as paid.
    if (!new URLSearchParams(location.search).has("back")) return load();
    history.replaceState(null, "", location.pathname);
    setChecking(true);
    let stop = false;
    void (async () => {
      for (let turn = 0; turn < 6 && !stop; turn++) {
        try {
          const found = await checkPayment(token);
          if (stop) return;
          setPage(found);
          if (!owing(found.pay_state)) break;
          // They may have come back without paying, so the buttons return while this goes on.
          if (turn === 1) setChecking(false);
        } catch (failed) {
          if (turn === 5) setProblem(says(failed));
        }
        await new Promise((done) => setTimeout(done, 3500));
      }
      if (!stop) {
        setChecking(false);
        load();
      }
    })();
    return () => {
      stop = true;
    };
  }, [token, load]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (failed) {
      setProblem(says(failed));
      if (failed instanceof ApiError && failed.code === "stale") load();
    } finally {
      setBusy(false);
    }
  };

  if (error && !page) {
    return (
      <main className="mx-auto max-w-md space-y-3 px-5 py-20 text-center" role="alert">
        <h1 className="text-xl font-semibold">
          {error.missing ? "There's no bill here" : "This page didn't load"}
        </h1>
        <p className="text-muted-foreground">
          {error.missing ? "Check the link, or ask the shop to send it again." : error.text}
        </p>
        {!error.missing && <Button onClick={load}>Try again</Button>}
      </main>
    );
  }
  if (!page) {
    return <BillLoading />;
  }

  const unpaid = owing(page.pay_state);
  const { address, parcel } = page;
  // The GST depends on where it goes, so the address comes before the money.
  const asking = Boolean(address?.open && (!address.now || changing));
  const part = page.pay_state === "part";
  const status = page.paid
    ? `Paid ${HOW[page.paid.method]}`
    : unpaid
      ? part
        ? `${rupees(page.due_paise)} due`
        : "Due"
      : undefined;
  const cancelled = page.status === "cancelled";
  const settled = !cancelled && page.paid;
  const kind = page.credit && !older ? "credit" : "bill";
  const paper = kind === "credit" ? page.credit : page.bill;
  return (
    <main className="scrollbar-thin h-dvh overflow-y-auto print:h-auto print:overflow-visible">
      <div
        className={cn(
          "mx-auto grid max-w-xl gap-5 px-4 py-6 sm:py-10 print:block print:max-w-none print:p-0",
          "lg:max-w-6xl lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-8",
        )}
      >
        <div className="space-y-5 lg:sticky lg:top-10 print:hidden">
          <header className="flex items-center gap-3">
            {page.shop.logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl(page.shop.logo)}
                alt=""
                className="h-11 max-w-24 rounded-md object-contain"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{page.shop.name}</p>
              <p className="text-[0.8125rem] text-muted-foreground tabular-nums">
                Order {page.order_no}
              </p>
            </div>
            {page.shop.phone && (
              <Button asChild variant="outline" className="h-10 shrink-0">
                <a href={`tel:${page.shop.phone.replace(/[^+\d]/g, "")}`} title={page.shop.phone}>
                  <Phone aria-hidden="true" />
                  Call
                </a>
              </Button>
            )}
          </header>

          <section
            aria-live="polite"
            className="rounded-2xl bg-card p-5 shadow-card sm:p-6"
            aria-label="Payment"
          >
            {checking && unpaid ? (
              <p className="flex items-center gap-2.5 font-medium">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Checking your payment
              </p>
            ) : (
              <>
                <h1>
                  <span
                    className={cn(
                      "flex items-center gap-2 font-medium",
                      settled ? "text-brand" : "text-muted-foreground",
                    )}
                  >
                    {settled && (
                      <span className="grid size-5 place-items-center rounded-full bg-brand text-card">
                        <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                      </span>
                    )}
                    {cancelled ? "Cancelled" : settled ? "Paid" : part ? "Left to pay" : "To pay"}
                  </span>
                  <span
                    className={cn(
                      "mt-1.5 block text-4xl font-semibold tracking-tight tabular-nums",
                      cancelled && "text-muted-foreground",
                    )}
                  >
                    {rupees(unpaid ? page.due_paise : page.total_paise)}
                  </span>
                </h1>
                {(cancelled || page.paid || page.says_paid || part) && (
                  <p className="mt-2 text-muted-foreground">
                    {cancelled
                      ? {
                          refund_due: "The shop will return your money.",
                          refunding: "Your money is on its way back to you.",
                          refunded: "Your money was returned.",
                          none: "There's nothing to pay.",
                        }[
                          page.pay_state === "refund_due" ||
                          page.pay_state === "refunding" ||
                          page.pay_state === "refunded"
                            ? page.pay_state
                            : "none"
                        ]
                      : page.paid
                        ? `${SENTENCE[page.paid.method]} on ${day(page.paid.at)}. Thank you.`
                        : page.says_paid
                          ? "You told the shop you've paid. They will check and send your bill."
                          : `You have paid ${rupees(page.paid_paise)} of ${rupees(page.total_paise)}.`}
                  </p>
                )}
                {(page.bill || page.credit) && (
                  <div className="mt-5 grid gap-2">
                    {page.credit && <Get token={token} kind="credit" />}
                    {page.bill && <Get token={token} kind="bill" />}
                  </div>
                )}
              </>
            )}

            {page.ready && page.status === "confirmed" && !address && (
              <p className="mt-3 font-medium text-brand">Your parts are ready to collect.</p>
            )}
            {unpaid && !checking && !asking && (
              <div className="mt-5 space-y-4">
                {page.online && (
                  <Button
                    className="h-12 w-full text-base"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => window.location.assign((await startPayment(token)).url))
                    }
                  >
                    {busy ? "Opening" : "Pay now"}
                  </Button>
                )}
                {page.online && (
                  <p className="text-center text-[0.8125rem] text-muted-foreground">
                    {page.test
                      ? "Test payment. No real money moves."
                      : "UPI, card or net banking, through Razorpay"}
                  </p>
                )}
                {page.upi && !page.says_paid && (
                  <div className={page.online ? "border-t pt-4" : undefined}>
                    <h2 className="font-medium">
                      {page.online ? "Or pay the shop's UPI ID" : "Pay by UPI"}
                    </h2>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      <span className="font-medium text-foreground select-all">{page.upi_id}</span>.
                      The shop checks this by hand, so your bill takes a little longer.
                    </p>
                    <div
                      role="img"
                      aria-label="QR code for any UPI app"
                      className="mx-auto mt-3 hidden w-44 rounded-xl bg-white p-2 sm:block [&_svg]:size-full"
                      dangerouslySetInnerHTML={{ __html: page.upi_qr ?? "" }}
                    />
                    <div className="mt-3 flex gap-2">
                      <Button asChild variant="outline" className="h-11 flex-1 sm:hidden">
                        <a href={page.upi}>Open UPI app</a>
                      </Button>
                      <Button
                        variant="outline"
                        className="h-11 flex-1"
                        disabled={busy}
                        onClick={() => void act(async () => setPage(await sayPaid(token)))}
                      >
                        <Check aria-hidden="true" />
                        I've paid
                      </Button>
                    </div>
                  </div>
                )}
                {!page.online && !page.upi && (
                  <p className="text-muted-foreground">
                    {address
                      ? "The shop will tell you how to pay."
                      : "Pay at the shop when you collect it."}
                  </p>
                )}
              </div>
            )}
            {problem && !asking && (
              <p role="alert" className="mt-3 text-destructive">
                {problem}
              </p>
            )}
          </section>

          {parcel && page.status === "confirmed" && (
            <section
              aria-label="Your parcel"
              className="space-y-3 rounded-2xl bg-card p-5 shadow-card sm:p-6"
            >
              <h2 className="text-base font-semibold">
                {parcel.delivered_at ? `Delivered on ${day(parcel.delivered_at)}` : "On the way"}
              </h2>
              <p>
                {parcel.carrier
                  ? `Sent with ${parcel.carrier} on ${day(parcel.sent_at)}.`
                  : `The shop is bringing it. It left on ${day(parcel.sent_at)}.`}
                {parcel.tracking_no && (
                  <>
                    {" "}
                    Tracking number{" "}
                    <span className="font-medium select-all">{parcel.tracking_no}</span>.
                  </>
                )}
              </p>
              {parcel.track_link && !parcel.delivered_at && (
                <Button asChild variant="outline" className="h-11 w-full">
                  <a href={parcel.track_link} target="_blank" rel="noreferrer">
                    Track it
                  </a>
                </Button>
              )}
            </section>
          )}
          {address && page.status === "confirmed" && (address.open || address.now) && (
            <section
              aria-label="Delivery address"
              className="rounded-2xl bg-card p-5 shadow-card sm:p-6"
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">
                  {asking ? "Where should we send it?" : "Goes to"}
                </h2>
                {address.open && address.now && !page.bill && (
                  <Button size="sm" variant="ghost" onClick={() => setChanging(!changing)}>
                    {changing ? "Keep it" : "Change"}
                  </Button>
                )}
              </div>
              {asking ? (
                <AddressForm
                  start={address.now ?? address.usual ?? {}}
                  busy={busy}
                  save={unpaid && page.online ? "Save and go to payment" : "Save address"}
                  onSave={(to) =>
                    void act(async () => {
                      setPage(await saveOwnAddress(token, to));
                      setChanging(false);
                    })
                  }
                />
              ) : (
                address.now && <AddressLines to={address.now} />
              )}
              {problem && asking && (
                <p role="alert" className="mt-3 text-destructive">
                  {problem}
                </p>
              )}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-3">
          {page.credit && page.bill && (
            <div
              role="group"
              aria-label="Show"
              className="flex gap-1 rounded-xl bg-foreground/6 p-1 print:hidden"
            >
              {[false, true].map((bill) => (
                <button
                  key={String(bill)}
                  type="button"
                  aria-pressed={older === bill}
                  onClick={() => setOlder(bill)}
                  className="h-10 flex-1 rounded-lg font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-control"
                >
                  {bill ? "First bill" : "Credit note"}
                </button>
              ))}
            </div>
          )}
          {paper ? (
            <BillPaper
              key={kind}
              bill={paper}
              status={kind === "credit" ? undefined : cancelled ? "Cancelled" : status}
              owed={
                kind === "bill" && part ? { paid: page.paid_paise, due: page.due_paise } : undefined
              }
            />
          ) : (
            <Order page={page} />
          )}
        </div>
      </div>
    </main>
  );
}

/** What was ordered, until there is a bill. */
function Order({ page }: { page: Page }) {
  const parts = page.lines.reduce((sum, line) => sum + line.total_paise, 0);
  const sums: [string, number][] = [
    ...(page.discount_paise || page.delivery_paise
      ? ([["Parts", parts]] as [string, number][])
      : []),
    ...(page.discount_paise ? ([["Discount", -page.discount_paise]] as [string, number][]) : []),
    ...(page.delivery_paise ? ([["Delivery", page.delivery_paise]] as [string, number][]) : []),
  ];
  return (
    <section aria-label="Order" className="rounded-2xl bg-card p-5 tabular-nums shadow-card sm:p-6">
      <h2 className="text-base font-semibold">Your order</h2>
      <ul className="mt-2 divide-y">
        {page.lines.map((line, index) => (
          <li key={index} className="flex justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="block font-medium wrap-anywhere">{line.name}</span>
              <span className="text-[0.8125rem] text-muted-foreground">
                {line.qty} at {exact(line.total_paise / line.qty)}
              </span>
            </span>
            <span className="font-medium">{exact(line.total_paise)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-2 border-t pt-4">
        {sums.map(([label, amount]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{exact(amount)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 text-base font-semibold">
          <dt>Total</dt>
          <dd className="text-lg">{exact(page.total_paise)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Get(props: { token: string; kind: "bill" | "credit" }) {
  return (
    <Button asChild variant="outline" className="h-11 w-full">
      <a href={`/api/bill/${props.token}/${props.kind}.pdf`} target="_blank" rel="noreferrer">
        <Download aria-hidden="true" />
        {props.kind === "bill" ? "Download the bill (PDF)" : "Download the credit note (PDF)"}
      </a>
    </Button>
  );
}
