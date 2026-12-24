import { useState } from "react";
import { rupees, type ShopOrder } from "@/lib/api";

/** What staff take off the parts and charge for delivery, above the total. */
export function Extras(props: {
  order: ShopOrder;
  busy: boolean;
  /** They can change the order at all, and take money off it. */
  open: boolean;
  discounts: boolean;
  onSave: (discount: number, delivery: number) => void;
}) {
  const { order } = props;
  const { discount_paise: discount, delivery_paise: delivery } = order;
  if (!props.open) {
    return (
      <>
        {[
          ["Discount", discount ? `-${rupees(discount)}` : null],
          ["Delivery", delivery ? rupees(delivery) : null],
        ].map(
          ([label, amount]) =>
            amount && (
              <p
                key={label}
                className="flex justify-between gap-4 border-b px-4 py-3 tabular-nums sm:px-5"
              >
                <span className="text-muted-foreground">{label}</span>
                <span className="font-medium">{amount}</span>
              </p>
            ),
        )}
      </>
    );
  }
  return (
    <div className="space-y-1.5 border-b px-4 py-3 sm:px-5">
      {props.discounts ? (
        <Amount
          key={`off-${order.version}`}
          label="Discount"
          paise={discount}
          most={999_999}
          busy={props.busy}
          onSave={(paise) => props.onSave(paise, delivery)}
        />
      ) : (
        discount > 0 && (
          <p className="flex h-9 items-center justify-between gap-4 tabular-nums">
            <span className="text-muted-foreground">Discount</span>
            <span className="font-medium">-{rupees(discount)}</span>
          </p>
        )
      )}
      <Amount
        key={`delivery-${order.version}`}
        label="Delivery"
        paise={delivery}
        most={100_000}
        busy={props.busy}
        onSave={(paise) => props.onSave(discount, paise)}
      />
    </div>
  );
}

/** Saves when you leave the box or press Enter. Empty means none. */
function Amount(props: {
  label: string;
  paise: number;
  /** In rupees. */
  most: number;
  busy: boolean;
  onSave: (paise: number) => void;
}) {
  const [text, setText] = useState(props.paise ? String(props.paise / 100) : "");
  const save = () => {
    const paise = Math.round(Number(text || 0) * 100);
    if (Number.isFinite(paise) && paise !== props.paise) props.onSave(paise);
  };
  return (
    <label className="flex items-center justify-between gap-4 text-muted-foreground">
      {props.label}
      <span className="flex h-9 items-center rounded-lg bg-muted px-2.5 text-foreground focus-within:bg-card focus-within:ring-2 focus-within:ring-ring">
        ₹
        <input
          inputMode="decimal"
          value={text}
          placeholder="0"
          disabled={props.busy}
          onChange={(event) => {
            const next = event.target.value;
            if (/^\d{0,6}(\.\d{0,2})?$/.test(next) && Number(next) <= props.most) setText(next);
          }}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          className="w-20 bg-transparent pl-1 text-right text-base font-medium tabular-nums outline-none sm:text-sm"
        />
      </span>
    </label>
  );
}
