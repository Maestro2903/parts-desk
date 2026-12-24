"use client";

import { cn } from "cn";
import { useState } from "react";
import { STATES, stateOfPin } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SendTo } from "@/lib/api";

const box =
  "h-11 w-full rounded-lg bg-muted px-3 font-normal outline-none focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring";

/** A delivery address. Staff and customers fill in the same one. */
export function AddressForm(props: {
  start: Partial<SendTo>;
  busy: boolean;
  save: string;
  onSave: (to: SendTo) => void;
}) {
  const { start } = props;
  const [pin, setPin] = useState(start.pincode ?? "");
  const [state, setState] = useState(start.state ?? "");
  const [missing, setMissing] = useState(false);
  return (
    <form
      className="grid grid-cols-2 gap-x-3 gap-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!state) return setMissing(true);
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? "").trim();
        props.onSave({
          name: text("name"),
          phone: text("phone"),
          address: text("address"),
          place: text("place"),
          pincode: pin,
          state,
        });
      }}
    >
      <label className="col-span-2 grid gap-1.5 font-medium">
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          autoComplete="name"
          defaultValue={start.name}
          className={box}
        />
      </label>
      <label className="col-span-2 grid gap-1.5 font-medium">
        Phone
        <input
          name="phone"
          type="tel"
          required
          minLength={10}
          maxLength={20}
          autoComplete="tel"
          defaultValue={start.phone}
          className={box}
        />
      </label>
      <label className="col-span-2 grid gap-1.5 font-medium">
        House, street and area
        <textarea
          name="address"
          required
          rows={2}
          minLength={5}
          maxLength={200}
          autoComplete="street-address"
          defaultValue={start.address}
          className={cn(box, "h-auto resize-y py-2.5")}
        />
      </label>
      <label className="grid gap-1.5 font-medium">
        PIN code
        <input
          name="pincode"
          required
          inputMode="numeric"
          pattern="[1-9][0-9]{5}"
          title="6 digits"
          maxLength={6}
          autoComplete="postal-code"
          value={pin}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "");
            setPin(next);
            const found = stateOfPin(next);
            if (found) setState(found);
          }}
          className={cn(box, "tabular-nums")}
        />
      </label>
      <label className="grid gap-1.5 font-medium">
        Town or city
        <input
          name="place"
          required
          minLength={2}
          maxLength={50}
          autoComplete="address-level2"
          defaultValue={start.place}
          className={box}
        />
      </label>
      <div className="col-span-2 grid gap-1.5 font-medium">
        <span id="address-state">State</span>
        <Select value={state} onValueChange={setState}>
          <SelectTrigger
            aria-labelledby="address-state"
            aria-invalid={missing && !state}
            className="h-11! w-full"
          >
            <SelectValue placeholder="Choose the state" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {STATES.map(([code, name]) => (
              <SelectItem key={code} value={code}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {missing && !state && (
          <span role="alert" className="text-[0.8125rem] font-normal text-destructive">
            Choose the state.
          </span>
        )}
      </div>
      <Button type="submit" disabled={props.busy} className="col-span-2 h-11">
        {props.busy ? "Saving" : props.save}
      </Button>
    </form>
  );
}

/** The address as it would be written on the parcel. */
export function AddressLines({ to }: { to: SendTo }) {
  return (
    <address className="leading-relaxed wrap-anywhere not-italic">
      <span className="font-medium">{to.name}</span>
      <br />
      {to.address}
      <br />
      {to.place} {to.pincode}, {STATES.find(([code]) => code === to.state)?.[1]}
      <br />
      <span className="tabular-nums">{to.phone}</span>
    </address>
  );
}
