import { cn } from "cn";
import { ChevronDown, Plus } from "lucide-react";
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
import { PartPhoto } from "@/components/PartPhoto";
import { inStock, rupees, type Part } from "@/lib/api";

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
          "-mx-2 flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-left font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent",
          props.adding
            ? "text-muted-foreground hover:text-foreground"
            : "text-[0.9375rem] leading-snug",
          !props.adding && !props.name && "mx-0 bg-look-soft px-3 text-look hover:bg-look-soft",
        )}
      >
        {props.adding && <Plus className="size-4 shrink-0" aria-hidden="true" />}
        {props.adding ? "Add a part" : (props.name ?? "Choose the part")}
        {!props.adding && <ChevronDown className="size-4 shrink-0 opacity-50" aria-hidden="true" />}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(27rem,calc(100vw-2rem))] p-0">
        <Command filter={everyWord}>
          <CommandInput
            placeholder="Search by part, bike or number"
            className="h-11 text-base sm:text-sm"
          />
          <CommandList className="max-h-80 p-1">
            <CommandEmpty>No part matches that.</CommandEmpty>
            {CATEGORY_IDS.map((id) => (
              <CommandGroup key={id} heading={CATEGORIES[id].label}>
                {props.parts
                  .filter((part) => part.category === id)
                  .map((part) => (
                    <CommandItem
                      key={part.id}
                      value={`${part.name} ${part.brand} ${part.sku}`}
                      onSelect={() => {
                        setOpen(false);
                        props.onPick(part);
                      }}
                      className="gap-3 py-2"
                    >
                      <PartPhoto part={part} className="size-9" />
                      <span className="min-w-0 flex-1">
                        <span className="block leading-snug font-medium">{part.name}</span>
                        <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                          <span className="inline-block first-letter:uppercase">
                            {inStock(part)}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">{rupees(part.price_paise)}</span>
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
