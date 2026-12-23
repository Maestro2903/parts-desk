import { cn } from "cn";
import { ChevronsUpDown, Plus } from "lucide-react";
import { useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { rupees, type Part } from "@/lib/api";

/** Every typed word must appear. Looser matching could put the wrong part under Enter. */
const everyWord = (value: string, search: string) => {
  const text = value.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
    ? 1
    : 0;
};

export function PartPicker(props: {
  parts: Part[];
  name: string | null;
  adding?: boolean;
  disabled: boolean;
  onPick: (part: Part) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={props.disabled}
        className={cn(
          "flex min-h-11 items-center gap-2 rounded-md text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-60",
          props.adding
            ? "px-3 hover:bg-ink/8"
            : "w-full justify-between border border-ink/35 bg-white/45 px-3 py-1.5 leading-snug hover:bg-white/80",
          !props.adding && !props.name && "border-2 border-serial text-serial",
        )}
      >
        {props.adding && <Plus className="size-4 shrink-0" aria-hidden="true" />}
        {props.adding ? "Add a part" : (props.name ?? "Choose a part")}
        {!props.adding && (
          <ChevronsUpDown className="size-4 shrink-0 opacity-60" aria-hidden="true" />
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        <Command filter={everyWord}>
          <CommandInput placeholder="Search by part, bike or number" className="h-11 text-base" />
          <CommandList className="max-h-80">
            <CommandEmpty>No part matches that.</CommandEmpty>
            {CATEGORY_IDS.map((id) => {
              const list = props.parts.filter((part) => part.category === id);
              return (
                <CommandGroup key={id} heading={CATEGORIES[id].label}>
                  {list.map((part) => (
                    <CommandItem
                      key={part.id}
                      value={`${part.name} ${part.brand} ${part.sku}`}
                      onSelect={() => {
                        setOpen(false);
                        props.onPick(part);
                      }}
                      className="items-baseline justify-between gap-3 text-base"
                    >
                      <span className="min-w-0">
                        {part.name}{" "}
                        <span className="text-sm text-muted-foreground">
                          {part.stock_qty ? `${part.stock_qty} in stock` : "out of stock"}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">{rupees(part.price_paise)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
