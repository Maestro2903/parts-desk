"use client";

import { Check, Download, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddressForm, AddressLines } from "@/components/AddressForm";
import { BillPaper, day } from "@/components/BillPaper";
import { BillLoading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  checkPayment,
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

/** Where a customer pays for one order and finds its bill afterwards. */
export function PayPage({ token }: { token: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [changing, setChanging] = useState(false);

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
  return (
    <main className="scrollbar-thin h-dvh overflow-y-auto">
      <div className="mx-auto max-w-xl space-y-5 px-4 py-6 sm:py-10">
        <header className="flex items-center gap-3">
          {page.shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl(page.shop.logo)}
              alt=""
              className="h-11 max-w-24 rounded-md bg-white object-contain"
            />
          )}
          <div>
            <p className="font-semibold">{page.shop.name}</p>
            <p className="text-[0.8125rem] text-muted-foreground tabular-nums">
              Order {page.order_no}
            </p>
          </div>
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
              <h1 className="text-3xl font-semibold tracking-tight tabular-nums">
                {rupees(unpaid ? page.due_paise : page.total_paise)}
              </h1>
              <p className="mt-1 text-muted-foreground">
                {page.status === "cancelled"
                  ? {
                      refund_due: "Cancelled. The shop will return your money.",
                      refunding: "Cancelled. Your money is on its way back to you.",
                      refunded: "Cancelled. Your money was returned.",
                      none: "This order was cancelled. There's nothing to pay.",
                    }[
                      page.pay_state === "refund_due" ||
                      page.pay_state === "refunding" ||
                      page.pay_state === "refunded"
                        ? page.pay_state
                        : "none"
                    ]
                  : page.paid
                    ? `Paid ${HOW[page.paid.method]} on ${day(page.paid.at)}. Thank you.`
                    : page.says_paid
                      ? "You told the shop you've paid. They will check and send your bill."
                      : part
                        ? `Left to pay. You have paid ${rupees(page.paid_paise)} of ${rupees(page.total_paise)}.`
                        : "To pay"}
              </p>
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
                    <span className="font-medium text-foreground">{page.upi_id}</span>. The shop
                    checks this by hand, so your bill takes a little longer.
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

        {page.credit && (
          <Paper token={token} kind="credit">
            <BillPaper bill={page.credit} />
          </Paper>
        )}
        {page.bill ? (
          <Paper token={token} kind="bill">
            <BillPaper
              bill={page.bill}
              status={page.status === "cancelled" ? "Cancelled" : status}
            />
          </Paper>
        ) : (
          <section aria-label="Order" className="rounded-2xl bg-card px-5 py-1 shadow-card sm:px-6">
            <ul className="divide-y">
              {[
                ...page.lines,
                ...(page.discount_paise
                  ? [{ name: "Discount", qty: 0, total_paise: -page.discount_paise }]
                  : []),
                ...(page.delivery_paise
                  ? [{ name: "Delivery", qty: 0, total_paise: page.delivery_paise }]
                  : []),
              ].map((line, index) => (
                <li key={index} className="flex justify-between gap-4 py-3">
                  <span className="min-w-0 wrap-anywhere">
                    {line.name}
                    {line.qty > 0 && <span className="text-muted-foreground"> x {line.qty}</span>}
                  </span>
                  <span className="font-medium tabular-nums">{rupees(line.total_paise)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {page.shop.phone && (
          <p className="text-center text-[0.8125rem] text-muted-foreground">
            Questions? Call{" "}
            <a
              href={`tel:${page.shop.phone.replace(/[^+\d]/g, "")}`}
              className="font-medium text-foreground underline underline-offset-4"
            >
              {page.shop.phone}
            </a>
          </p>
        )}
      </div>
    </main>
  );
}

function Paper(props: { token: string; kind: "bill" | "credit"; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      {props.children}
      <Button asChild variant="outline" className="h-11 w-full">
        <a href={`/api/bill/${props.token}/${props.kind}.pdf`} target="_blank" rel="noreferrer">
          <Download aria-hidden="true" />
          {props.kind === "bill" ? "Download the bill (PDF)" : "Download the credit note (PDF)"}
        </a>
      </Button>
    </div>
  );
}
