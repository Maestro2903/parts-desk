import { cn } from "cn";
import { Copy, Download, ExternalLink, Printer } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AddressForm, AddressLines } from "@/components/AddressForm";
import { useApp } from "@/components/AppShell";
import { day } from "@/components/BillPaper";
import { field } from "@/components/shop/PartForm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  askAddress,
  cannotWrite,
  ewayFile,
  labelFile,
  parcelArrived,
  parcelCameBack,
  rupees,
  saveParcel,
  saveSendTo,
  until,
  type ParcelForm,
  type SendBy,
  type ShopOrder,
} from "@/lib/api";

type Act = (change: (order: ShopOrder) => Promise<ShopOrder>) => void;

const WAYS: [SendBy, string, string][] = [
  ["post", "India Post", "Speed Post or parcel"],
  ["courier", "Courier", "DTDC, Blue Dart, ST Courier"],
  ["transport", "Bus or lorry", "A parcel office"],
  ["own", "Our own vehicle", "You or your staff"],
];
const SITE = "https://ewaybillgst.gov.in";

/** India Post's numbers end in a check digit, so one wrong digit can be noticed. */
const isPostNumber = (text: string) => {
  const number = text.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{9}IN$/.test(number)) return false;
  const sum = [8, 6, 4, 2, 3, 5, 9, 7].reduce(
    (total, weight, at) => total + weight * Number(number[at + 2]),
    0,
  );
  const digit = 11 - (sum % 11);
  return Number(number[10]) === (digit === 10 ? 0 : digit === 11 ? 5 : digit);
};

/** Where the parts go, and how they get there. */
export function Sending(props: {
  order: ShopOrder;
  busy: boolean;
  problem: string | null;
  act: Act;
}) {
  const { order, busy } = props;
  const { can } = useApp();
  const [open, setOpen] = useState<"address" | "parcel" | null>(null);
  const [sure, setSure] = useState(false);
  // The page's own message is hidden behind a dialog, so the dialog shows it too.
  const [tried, setTried] = useState(false);
  const act: Act = (change) => {
    setTried(true);
    props.act(change);
  };
  const show = (which: "address" | "parcel" | null) => {
    setTried(false);
    setOpen(which);
  };
  const problem = tried && !busy && props.problem && (
    <p role="alert" className="text-destructive">
      {props.problem}
    </p>
  );
  const parcel = order.shipment;
  const sent = Boolean(parcel?.sent_at && !parcel.returned_at);
  const back = Boolean(parcel?.returned_at);
  const confirmed = order.status === "confirmed";
  const collected = Boolean(order.handed_over_at) && !sent;
  const packs = can("pack") && confirmed;
  if (!order.payable || collected || (!confirmed && !parcel)) return null;
  if (!order.to_send && !packs) return null;

  return (
    <section aria-label="Delivery" className="mt-4 rounded-2xl shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3.5 sm:px-5">
        <h3 className="mr-auto font-semibold">Delivery</h3>
        <p className="text-[0.8125rem] font-medium">
          {parcel?.delivered_at
            ? `Delivered ${day(parcel.delivered_at)}`
            : sent
              ? "On the way"
              : back
                ? "Came back"
                : order.send_to
                  ? "To send"
                  : order.to_send
                    ? "Needs an address"
                    : "Collected at the shop"}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-3 border-t px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1 basis-56">
          {order.send_to ? (
            <AddressLines to={order.send_to} />
          ) : (
            <p className="text-muted-foreground">
              {order.to_send ? (
                <>Online payment waits for it, because the GST on the bill depends on the state.</>
              ) : (
                "They collect this order. Add an address to send it by post, courier or your own vehicle."
              )}
            </p>
          )}
        </div>
        {packs && !sent && (
          <div className="flex flex-wrap gap-2">
            {!order.send_to && order.can_write && can("sell") && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  act(async (now) => {
                    const next = await askAddress(now);
                    toast("The customer has a link to fill it in");
                    return next;
                  })
                }
              >
                Ask the customer
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => show("address")}>
              {order.send_to ? "Change" : "Add address"}
            </Button>
          </div>
        )}
        {order.to_send && !order.send_to && !order.can_write && (
          <p className="basis-full text-[0.8125rem] text-muted-foreground">{cannotWrite(order)}</p>
        )}
      </div>

      {parcel && !back && (sent || parcel.eway_no || parcel.tracking_no) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 border-t px-4 py-3.5 sm:px-5">
          <Row name={sent ? "Sent with" : "Going with"}>
            {parcel.carrier || "Our own vehicle"}
            {parcel.vehicle_no && `, ${parcel.vehicle_no}`}
            {parcel.sent_at && (
              <span className="text-muted-foreground">, {day(parcel.sent_at)}</span>
            )}
          </Row>
          {parcel.tracking_no && (
            <Row name="Tracking">
              <CopyText text={parcel.tracking_no} what="tracking number" />
              {parcel.track_link && (
                <a
                  href={parcel.track_link}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 inline-flex items-center gap-1 rounded underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Track
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              )}
            </Row>
          )}
          {(parcel.eway_no || parcel.eway_by_carrier) && (
            <Row name="E-way bill">
              {parcel.eway_no ? (
                <CopyText text={parcel.eway_no} what="e-way bill number" />
              ) : (
                "Made by the carrier"
              )}
              {parcel.eway_until && !parcel.delivered_at && (
                <span className="text-muted-foreground">, until {until(parcel.eway_until)}</span>
              )}
            </Row>
          )}
        </dl>
      )}

      {!confirmed && parcel?.eway_no && (
        <p className="border-t px-4 py-3 text-look sm:px-5">
          Cancel its e-way bill on the e-way bill site too. That works only in the first 24 hours.
        </p>
      )}
      {packs && back && (
        <p className="border-t px-4 py-3 text-look sm:px-5">
          The parcel came back on {day(parcel!.returned_at!)}. Send it again, or cancel the order to
          put the parts back in stock.
        </p>
      )}
      {packs &&
        order.to_send &&
        !parcel?.delivered_at &&
        order.warnings.map((text) => (
          <p key={text} className="border-t px-4 py-3 text-look sm:px-5">
            {text}
          </p>
        ))}

      {packs && order.to_send && !parcel?.delivered_at && (
        <div className="flex flex-wrap gap-2 border-t px-4 py-3 sm:px-5">
          {sent ? (
            sure ? (
              <>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setSure(false);
                    act(parcelCameBack);
                  }}
                >
                  Yes, it's back in the shop
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
                  No
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" disabled={busy} onClick={() => act(parcelArrived)}>
                  Delivered
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => show("parcel")}>
                  {parcel?.tracking_no || parcel?.method === "own"
                    ? "Edit details"
                    : "Add tracking number"}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSure(true)}>
                  It came back
                </Button>
              </>
            )
          ) : (
            <Button
              size="sm"
              variant={order.send_to ? "default" : "outline"}
              disabled={busy}
              onClick={() => show("parcel")}
            >
              {back ? "Send it again" : "Send it"}
            </Button>
          )}
          {order.send_to && !sure && (
            <Button size="sm" variant="outline" asChild>
              <a href={labelFile(order.id)} target="_blank" rel="noreferrer">
                <Printer aria-hidden="true" />
                Address label
              </a>
            </Button>
          )}
        </div>
      )}

      <Dialog open={open === "address"} onOpenChange={(is) => show(is ? "address" : null)}>
        <DialogContent className="scrollbar-thin max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Where should it go?</DialogTitle>
            <DialogDescription>
              Kept for this customer's next order too. The GST on the bill follows the state.
            </DialogDescription>
          </DialogHeader>
          {problem}
          <AddressForm
            start={
              order.send_to ??
              order.usual_send_to ?? {
                name: order.customer_name,
                phone: order.customer_phone ?? "",
              }
            }
            busy={busy}
            save="Save address"
            onSave={(to) =>
              act(async (now) => {
                const next = await saveSendTo(now, to);
                show(null);
                return next;
              })
            }
          />
        </DialogContent>
      </Dialog>

      <Dialog open={open === "parcel"} onOpenChange={(is) => show(is ? "parcel" : null)}>
        <DialogContent className="scrollbar-thin max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {sent ? "Parcel details" : `Send order ${order.order_no}`}
            </DialogTitle>
            <DialogDescription>
              {sent
                ? "A new tracking number is sent to the customer."
                : "The bill is made and the customer is told when you mark it as sent."}
            </DialogDescription>
          </DialogHeader>
          <Parcel
            order={order}
            busy={busy}
            problem={problem}
            act={act}
            sent={sent}
            onDone={() => show(null)}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 wrap-anywhere tabular-nums">{children}</dd>
    </>
  );
}

function CopyText({ text, what }: { text: string; what: string }) {
  return (
    <button
      type="button"
      aria-label={`Copy the ${what} ${text}`}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => toast("Copied"),
          () => toast.error("Couldn't copy it"),
        )
      }
      className="inline-flex items-center gap-1.5 rounded font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {text}
      <Copy className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

function Parcel(props: {
  order: ShopOrder;
  busy: boolean;
  problem: React.ReactNode;
  act: Act;
  sent: boolean;
  onDone: () => void;
}) {
  const { order, busy, act, sent } = props;
  const old = order.shipment?.returned_at ? null : order.shipment;
  const [form, setForm] = useState<ParcelForm>({
    method: old?.method ?? "post",
    carrier: old?.method === "post" ? "" : (old?.carrier ?? ""),
    tracking_no: old?.tracking_no ?? "",
    tracking_url: old?.tracking_url ?? "",
    vehicle_no: old?.vehicle_no ?? "",
    transporter_id: old?.transporter_id ?? "",
    distance_km: old?.distance_km ?? null,
    eway_no: old?.eway_no ?? "",
    eway_by_carrier: old?.eway_by_carrier ?? false,
  });
  const set = (patch: Partial<ParcelForm>) => setForm((now) => ({ ...now, ...patch }));
  const { method } = form;
  const post = method === "post";
  const own = method === "own";
  const eway = Boolean(order.eway?.over) && !post;
  const blocked = !own && !order.send_to;
  const text = (key: keyof ParcelForm) => ({
    value: String(form[key] ?? ""),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => set({ [key]: event.target.value }),
    className: field,
  });

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        act(async (now) => {
          // Only what is on the screen, not what was typed for another way of sending.
          const shown = {
            ...form,
            vehicle_no: own || (eway && !form.eway_by_carrier) ? form.vehicle_no : "",
            ...(eway ? {} : { transporter_id: "", eway_no: "", eway_by_carrier: false }),
          };
          const next = await saveParcel(now, shown, !sent);
          toast(sent ? "Saved" : now.can_write ? "Sent. The customer knows" : "Marked as sent");
          props.onDone();
          return next;
        });
      }}
    >
      {!sent && (
        <div role="radiogroup" aria-label="How it goes" className="grid grid-cols-2 gap-2">
          {WAYS.map(([id, name, note]) => (
            <label
              key={id}
              className={cn(
                "flex cursor-pointer gap-2.5 rounded-lg px-3 py-2.5 shadow-control has-focus-visible:ring-2 has-focus-visible:ring-ring",
                method === id && "bg-muted",
              )}
            >
              <input
                type="radio"
                name="method"
                checked={method === id}
                onChange={() => set({ method: id })}
                className="mt-0.5 size-4 shrink-0 accent-primary outline-none"
              />
              <span>
                <span className="block font-medium">{name}</span>
                <span className="block text-[0.8125rem] text-muted-foreground">{note}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {!post && !own && (
        <label className="grid gap-1.5 font-medium">
          {method === "courier" ? "Courier" : "Transport company"}
          <input {...text("carrier")} required maxLength={40} list="carriers" />
          <datalist id="carriers">
            {["Blue Dart", "Delhivery", "DTDC", "Professional Couriers", "ST Courier"].map(
              (name) => (
                <option key={name} value={name} />
              ),
            )}
          </datalist>
        </label>
      )}
      {!own && (
        <label className="grid gap-1.5 font-medium">
          {method === "transport" ? "Receipt number" : "Tracking number"}
          <input
            {...text("tracking_no")}
            maxLength={40}
            autoCapitalize="characters"
            placeholder={post ? "EE123456785IN" : undefined}
          />
          <span
            role="status"
            className={cn(
              "text-[0.8125rem] font-normal text-muted-foreground",
              post && form.tracking_no && !isPostNumber(form.tracking_no) && "text-look",
            )}
          >
            {post && form.tracking_no && !isPostNumber(form.tracking_no)
              ? "This doesn't look like an India Post number. Check it against the receipt."
              : "You can add it later, when you have the receipt."}
          </span>
        </label>
      )}
      {!own && !post && (
        <label className="grid gap-1.5 font-medium">
          Tracking link
          <input
            {...text("tracking_url")}
            type="url"
            maxLength={300}
            pattern="https://.*"
            title="A link that starts with https://"
            placeholder="Optional"
          />
        </label>
      )}
      {own && !eway && (
        <label className="grid gap-1.5 font-medium">
          Vehicle number
          <input {...text("vehicle_no")} maxLength={20} placeholder="Optional, TN09AB1234" />
        </label>
      )}

      {eway && (
        <fieldset className="space-y-4 rounded-xl bg-muted p-4 [&_input:not([type=checkbox])]:bg-card">
          <legend className="sr-only">E-way bill</legend>
          <div>
            <h4 className="font-semibold">E-way bill</h4>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              {order.eway!.inside
                ? `Goods worth more than ${rupees(order.eway!.limit_paise)} need one before they leave.`
                : `It goes to another state, where anything over ${rupees(order.eway!.limit_paise)} needs one before it leaves.`}
            </p>
          </div>
          {!own && (
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={form.eway_by_carrier}
                onChange={(event) => set({ eway_by_carrier: event.target.checked })}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                The {method === "courier" ? "courier" : "transport company"} makes it for us
              </span>
            </label>
          )}
          {!form.eway_by_carrier && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid content-start gap-1.5 font-medium">
                  Vehicle number
                  <input {...text("vehicle_no")} maxLength={20} placeholder="TN09AB1234" />
                </label>
                <label className="grid content-start gap-1.5 font-medium">
                  Distance in km
                  <input
                    type="number"
                    min={1}
                    max={4000}
                    placeholder="Optional"
                    value={form.distance_km ?? ""}
                    onChange={(event) =>
                      set({ distance_km: event.target.value ? Number(event.target.value) : null })
                    }
                    className={field}
                  />
                </label>
                {!own && (
                  <label className="col-span-2 grid gap-1.5 font-medium">
                    Transporter ID
                    <input
                      {...text("transporter_id")}
                      maxLength={20}
                      placeholder="If you don't know the vehicle yet"
                    />
                  </label>
                )}
              </div>
              {!sent && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || blocked}
                    onClick={() =>
                      act(async (now) => {
                        const next = await saveParcel(now, form, false);
                        const { name, file } = await ewayFile(next);
                        download(name, file);
                        return next;
                      })
                    }
                  >
                    <Download aria-hidden="true" />
                    Get the file
                  </Button>
                  <p className="text-[0.8125rem] text-muted-foreground">
                    Upload it on the{" "}
                    <a
                      href={SITE}
                      target="_blank"
                      rel="noreferrer"
                      className="text-foreground underline underline-offset-4"
                    >
                      e-way bill site
                    </a>{" "}
                    under e-Waybill, Generate Bulk. This makes the bill, so check the address first.
                  </p>
                </div>
              )}
              <label className="grid gap-1.5 font-medium">
                E-way bill number
                <input
                  {...text("eway_no")}
                  inputMode="numeric"
                  maxLength={20}
                  placeholder="12 or 14 digits"
                />
              </label>
            </>
          )}
        </fieldset>
      )}

      {blocked && !sent && (
        <p className="text-look">Add the delivery address before you mark it as sent.</p>
      )}
      {props.problem}
      <div className="flex justify-end gap-2">
        {!sent && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={(event) => {
              if (!event.currentTarget.form?.reportValidity()) return;
              act(async (now) => {
                const next = await saveParcel(now, form, false);
                toast("Saved");
                props.onDone();
                return next;
              });
            }}
          >
            Save for later
          </Button>
        )}
        <Button type="submit" disabled={busy || (blocked && !sent)}>
          {sent ? "Save" : "Mark as sent"}
        </Button>
      </div>
    </form>
  );
}

function download(name: string, file: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
