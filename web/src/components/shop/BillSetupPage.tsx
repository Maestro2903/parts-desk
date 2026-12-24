"use client";

import { cn } from "cn";
import { Copy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BillPaper } from "@/components/BillPaper";
import { PageBar } from "@/components/PageBar";
import { HsnPicker } from "@/components/shop/HsnPicker";
import { field } from "@/components/shop/PartForm";
import { STATES } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  loadBillSetup,
  logoUrl,
  removeLogo,
  saveBillSetup,
  saveLogo,
  type BillData,
  type BillSetup,
  type Profile,
  type TaxMode,
} from "@/lib/api";

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";
const TITLE: Record<TaxMode, string> = {
  none: "Bill",
  regular: "Tax Invoice",
  composition: "Bill of Supply",
};

export function BillSetupPage() {
  const [setup, setSetup] = useState<BillSetup | null>(null);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setError(null);
    loadBillSetup().then(
      (found) => {
        setSetup(found);
        setDraft(found.profile);
      },
      (problem) => setError(says(problem)),
    );
  }, []);
  useEffect(load, [load]);

  const changed =
    setup !== null && draft !== null && JSON.stringify(draft) !== JSON.stringify(setup.profile);
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    // Links inside the app don't unload the page, so they are asked about here.
    const ask = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank" || event.metaKey || event.ctrlKey)
        return;
      if (window.confirm("Leave without saving your changes?")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", ask, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", ask, true);
    };
  }, [changed]);

  const act = async (work: () => Promise<BillSetup>, done: string, keepDraft = false) => {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      setSetup(next);
      // Changing the logo must not lose what is typed in the form.
      setDraft((now) => (keepDraft && now ? { ...now, logo: next.profile.logo } : next.profile));
      toast.success(done);
    } catch (problem) {
      setError(says(problem));
      // The form is long, and the message at its top may be out of sight.
      toast.error(says(problem));
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<Profile>) => setDraft((now) => now && { ...now, ...patch });
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Bill setup">
        <Button size="sm" type="submit" form="bill-setup" disabled={busy || !changed}>
          {busy ? "Saving" : "Save"}
        </Button>
      </PageBar>
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {!setup || !draft ? (
          error ? (
            <div role="alert" className="space-y-3 p-6">
              <p>{error}</p>
              <Button variant="outline" onClick={load}>
                Try again
              </Button>
            </div>
          ) : (
            <div role="status" aria-label="Loading" className="mx-auto max-w-2xl space-y-4 p-8">
              <Skeleton className="h-20" />
              <Skeleton className="h-72" />
            </div>
          )
        ) : (
          <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-10 px-4 py-7 sm:px-6 xl:grid-cols-[minmax(0,1fr)_28rem]">
            <div className="min-w-0 space-y-10">
              <form
                id="bill-setup"
                className="space-y-10"
                onSubmit={(event) => {
                  event.preventDefault();
                  void act(() => saveBillSetup(draft), "Saved. New bills use these details.");
                }}
              >
                {error && (
                  <p role="alert" className="text-destructive">
                    {error}
                  </p>
                )}
                <Group title="Your shop">
                  <div className="flex items-center gap-4">
                    <div className="grid h-20 w-32 shrink-0 place-items-center overflow-hidden rounded-lg bg-white shadow-control">
                      {draft.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={logoUrl(draft.logo)}
                          alt="Your logo"
                          className="max-h-18 max-w-30 object-contain"
                        />
                      ) : (
                        <span className="text-[0.8125rem] text-[#5d6464]">No logo</span>
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => picker.current?.click()}
                        >
                          {draft.logo ? "Change logo" : "Add logo"}
                        </Button>
                        {draft.logo && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => void act(removeLogo, "Logo removed", true)}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                      <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">
                        PNG, JPG or WebP, up to 4 MB
                      </p>
                    </div>
                    <input
                      ref={picker}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      aria-label="Logo file"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        if (file.size > 4 * 1024 * 1024)
                          return setError("That file is over 4 MB. Choose a smaller one.");
                        void act(() => saveLogo(file), "Logo saved", true);
                      }}
                    />
                  </div>
                  <Field
                    label="Shop name"
                    required
                    maxLength={60}
                    value={draft.name}
                    onChange={(name) => set({ name })}
                  />
                  <label className="grid gap-1.5 font-medium">
                    Address
                    <textarea
                      rows={3}
                      maxLength={250}
                      value={draft.address}
                      required={draft.tax_mode !== "none"}
                      onChange={(event) => set({ address: event.target.value })}
                      className={cn(field, "h-auto resize-y py-2")}
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Town or city"
                      maxLength={40}
                      value={draft.place}
                      onChange={(place) => set({ place })}
                    />
                    <Field
                      label="PIN code"
                      maxLength={6}
                      pattern="[1-9][0-9]{5}"
                      title="6 digits"
                      value={draft.pincode}
                      onChange={(pin) => set({ pincode: pin.replace(/\D/g, "") })}
                    />
                    <Field
                      label="Phone"
                      type="tel"
                      maxLength={40}
                      value={draft.phone}
                      onChange={(phone) => set({ phone })}
                    />
                    <Field
                      label="Email"
                      type="email"
                      maxLength={80}
                      value={draft.email}
                      onChange={(email) => set({ email })}
                    />
                  </div>
                  <Choose
                    id="state"
                    label="State"
                    value={draft.state}
                    onChange={(state) => set({ state })}
                    options={STATES}
                  />
                </Group>

                <Group title="GST">
                  <div role="radiogroup" aria-label="GST registration" className="grid gap-2">
                    {(
                      [
                        ["none", "Not registered", "A plain bill without tax."],
                        ["regular", "Registered", "A tax invoice showing the GST in each price."],
                        [
                          "composition",
                          "Composition scheme",
                          "A bill of supply. You don't charge customers GST.",
                        ],
                      ] as const
                    ).map(([id, label, note]) => (
                      <label
                        key={id}
                        className={cn(
                          "flex cursor-pointer gap-3 rounded-lg px-3.5 py-3 shadow-control has-focus-visible:ring-2 has-focus-visible:ring-ring",
                          draft.tax_mode === id && "bg-muted",
                        )}
                      >
                        <input
                          type="radio"
                          name="tax_mode"
                          checked={draft.tax_mode === id}
                          onChange={() => set({ tax_mode: id })}
                          className="mt-0.5 size-4 accent-primary outline-none"
                        />
                        <span>
                          <span className="block font-medium">{label}</span>
                          <span className="block text-[0.8125rem] text-muted-foreground">
                            {note}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {draft.tax_mode !== "none" && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="GSTIN"
                        required
                        maxLength={15}
                        value={draft.gstin}
                        onChange={(gstin) => set({ gstin: gstin.toUpperCase() })}
                      />
                      <div className="grid content-start gap-1.5 font-medium">
                        <span>Usual HSN code</span>
                        <HsnPicker
                          label="Usual HSN code"
                          value={draft.hsn}
                          empty="Choose the code"
                          onPick={(hsn) => set({ hsn })}
                        />
                      </div>
                      {draft.tax_mode === "regular" && (
                        <Choose
                          id="rate"
                          label="Usual GST rate"
                          value={String(draft.gst_rate)}
                          onChange={(rate) => set({ gst_rate: Number(rate) })}
                          options={["0", "5", "18", "40"].map((rate) => [rate, `${rate}%`])}
                        />
                      )}
                      <p className="text-[0.8125rem] text-muted-foreground sm:col-span-2">
                        Your prices already include GST. A part can have its own code and rate, set
                        when you edit it in Stock.{" "}
                        <Link
                          href="/shop/hsn"
                          target="_blank"
                          className="text-foreground underline underline-offset-4"
                        >
                          Check every part's code
                        </Link>
                        , then confirm them with your accountant.
                      </p>
                    </div>
                  )}
                </Group>

                {draft.tax_mode !== "none" && (
                  <Group title="E-way bills">
                    <Field
                      label="Needed inside your state above, in rupees"
                      type="number"
                      min={50000}
                      max={5000000}
                      required
                      value={String(draft.eway_limit_paise / 100)}
                      onChange={(rupees) =>
                        set({ eway_limit_paise: Math.round(Number(rupees) * 100) })
                      }
                      hint="The national limit is ₹50,000. Some states, such as Tamil Nadu, are reported to allow ₹1,00,000 inside the state. Ask your accountant before you raise it. To other states it is always ₹50,000."
                    />
                  </Group>
                )}

                <Group title="On the bill">
                  <Field
                    label="Bill number starts with"
                    required
                    maxLength={3}
                    pattern="[A-Za-z0-9]{1,3}"
                    title="1 to 3 letters or digits"
                    value={draft.prefix}
                    onChange={(prefix) => set({ prefix: prefix.toUpperCase() })}
                    hint={`The first one is ${draft.prefix || "PD"}/26-27/0001. Numbers start again every April.`}
                  />
                  <label className="grid gap-1.5 font-medium">
                    Note at the bottom
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={draft.footer}
                      placeholder="Electrical parts can't be returned."
                      onChange={(event) => set({ footer: event.target.value })}
                      className={cn(field, "h-auto resize-y py-2")}
                    />
                  </label>
                </Group>

                <Group title="Pay straight to your UPI">
                  <Field
                    label="UPI ID"
                    maxLength={40}
                    value={draft.upi_id}
                    placeholder="shopname@okbank"
                    onChange={(upi_id) => set({ upi_id: upi_id.trim() })}
                    hint="Customers see a QR code with the amount filled in. You check your UPI app and mark the order as paid."
                  />
                </Group>
              </form>
              <Razorpay {...setup.razorpay} />
            </div>

            <aside className="min-w-0 xl:sticky xl:top-7 xl:self-start">
              <h2 className="mb-3 text-base font-semibold">Preview</h2>
              <BillPaper bill={preview(setup.sample, draft)} />
              {changed && (
                <p className="mt-3 text-[0.8125rem] text-muted-foreground">
                  Not saved yet. Bills you've already made never change.
                </p>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

/** The sample bill with what is typed so far. The server works out the real tax the same way. */
function preview(sample: BillData, draft: Profile): BillData {
  const gst = draft.tax_mode === "regular";
  const lines = sample.lines.map((line) => ({
    ...line,
    hsn: draft.tax_mode === "none" ? "" : draft.hsn,
    rate: gst ? draft.gst_rate : undefined,
  }));
  const half = lines.reduce((sum, line) => {
    const before = Math.round((line.total_paise * 100) / (100 + draft.gst_rate));
    return sum + Math.floor((line.total_paise - before) / 2);
  }, 0);
  const state = STATES.find(([code]) => code === draft.state)?.[1] ?? "";
  return {
    ...sample,
    title: TITLE[draft.tax_mode],
    tax_mode: draft.tax_mode,
    number: sample.number.replace(/^[^/]*/, draft.prefix || "PD"),
    shop: {
      ...draft,
      name: draft.name || "Your shop",
      gstin: draft.tax_mode === "none" ? "" : draft.gstin,
      state,
      state_code: draft.state,
    },
    to: { ...sample.to, state, state_code: draft.state },
    lines,
    taxable: sample.total_paise - 2 * half,
    cgst: half,
    sgst: half,
    igst: 0,
  };
}

function Razorpay(props: BillSetup["razorpay"]) {
  return (
    <section aria-labelledby="razorpay">
      <h2 id="razorpay" className="text-base font-semibold">
        Online payments with Razorpay
      </h2>
      {props.ready ? (
        <p className="mt-1.5">
          {props.test
            ? "On, with test keys. Customers can try it but no real money moves."
            : "On. Customers can pay by UPI, card or net banking."}
        </p>
      ) : (
        <p className="mt-1.5 text-muted-foreground">
          Off. With it, orders turn to paid and bills go out without anyone checking.
        </p>
      )}
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-muted-foreground">
        {!props.ready && (
          <li>
            In Razorpay, make an API key, then add it to the server as RAZORPAY_KEY_ID and
            RAZORPAY_KEY_SECRET.
          </li>
        )}
        <li>In Razorpay, open Webhooks and add one with this address and secret.</li>
        <li>
          Turn on these events: payment_link.paid, payment_link.cancelled, payment_link.expired,
          refund.processed and refund.failed.
        </li>
      </ol>
      <div className="mt-4 space-y-3">
        <CopyLine label="Webhook address" value={props.webhook} />
        <CopyLine label="Webhook secret" value={props.secret} secret />
      </div>
    </section>
  );
}

function CopyLine(props: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!props.secret);
  return (
    <div>
      <p className="mb-1 font-medium">{props.label}</p>
      <div className="flex items-center gap-1.5 rounded-lg bg-muted p-1.5 pl-3">
        <code className="min-w-0 flex-1 font-mono text-[0.8125rem] break-all">
          {shown ? props.value : "•".repeat(16)}
        </code>
        {props.secret && (
          <Button size="sm" variant="ghost" onClick={() => setShown(!shown)}>
            {shown ? "Hide" : "Show"}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          aria-label={`Copy the ${props.label.toLowerCase()}`}
          onClick={() =>
            void navigator.clipboard.writeText(props.value).then(
              () => toast.success("Copied"),
              () => toast.error("Couldn't copy. Select it and copy it."),
            )
          }
        >
          <Copy aria-hidden="true" />
          Copy
        </Button>
      </div>
    </div>
  );
}

function Group(props: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={props.title} className="space-y-4">
      <h2 className="text-base font-semibold">{props.title}</h2>
      {props.children}
    </section>
  );
}

function Field({
  label,
  hint,
  onChange,
  ...input
}: { label: string; hint?: string; value: string; onChange: (value: string) => void } & Omit<
  React.ComponentProps<"input">,
  "value" | "onChange"
>) {
  return (
    <label className="grid content-start gap-1.5 font-medium">
      {label}
      <input {...input} onChange={(event) => onChange(event.target.value)} className={field} />
      {hint && <span className="text-[0.8125rem] font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Choose(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
}) {
  return (
    <div className="grid content-start gap-1.5 font-medium">
      <span id={`${props.id}-label`}>{props.label}</span>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger aria-labelledby={`${props.id}-label`} className="h-10! w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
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
