"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { findHsn, type HsnCode } from "@/lib/api";
import { cn } from "cn";

/** What the list has for some words, a moment after the typing stops. */
export function useHsnSearch(text: string) {
  const [found, setFound] = useState<HsnCode[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!text.trim()) {
      setFailed(false);
      return setFound(null);
    }
    let stop = false;
    const wait = setTimeout(() => {
      findHsn(text).then(
        (codes) => {
          if (stop) return;
          setFailed(false);
          setFound(codes);
        },
        () => !stop && setFailed(true),
      );
    }, 200);
    return () => {
      stop = true;
      clearTimeout(wait);
    };
  }, [text]);
  return { found, failed };
}

/** Finds a code on the official GST list, by number or by what the goods are called. */
export function HsnPicker(props: {
  /** Read out before the code, as in "HSN code". */
  label: string;
  value: string;
  empty: string;
  /** What to look for when it opens, usually the name of the part. */
  start?: string;
  /** Shown as a way back to the usual code. */
  clear?: string;
  disabled?: boolean;
  className?: string;
  onPick: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { found, failed } = useHsnSearch(open ? text : "");

  const pick = (code: string) => {
    setOpen(false);
    props.onPick(code);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(is) => {
        setOpen(is);
        if (is) setText(props.start ?? "");
      }}
    >
      <PopoverTrigger
        type="button"
        disabled={props.disabled}
        aria-label={`${props.label}: ${props.value || props.empty}`}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-lg bg-muted px-3 text-left font-normal tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
          props.className,
        )}
      >
        <span className={cn("truncate", !props.value && "text-muted-foreground")}>
          {props.value || props.empty}
        </span>
        <ChevronDown className="size-4 shrink-0 opacity-50" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={16}
        className="w-[min(27rem,calc(100vw-2rem))] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Brake shoe, or 8714"
            className="h-11 text-base sm:text-sm"
          />
          <CommandList className="max-h-80 p-1">
            {found?.map(({ code, text: covers, rate }) => (
              <CommandItem
                key={code}
                value={code}
                onSelect={() => pick(code)}
                className="items-start gap-3 py-2"
              >
                <span className="w-18 shrink-0 font-medium tabular-nums">{code}</span>
                <span className="min-w-0 flex-1 leading-snug text-muted-foreground">{covers}</span>
                {rate !== null && <span className="shrink-0 tabular-nums">{rate}%</span>}
              </CommandItem>
            ))}
            {props.clear && props.value && (!text.trim() || text === props.start) && (
              <CommandItem value="clear" onSelect={() => pick("")} className="py-2">
                {props.clear}
              </CommandItem>
            )}
            {failed ? (
              <p role="alert" className="p-4 text-center text-destructive">
                The search didn't work. Try again.
              </p>
            ) : (
              found?.length === 0 && (
                <CommandEmpty>Nothing matches. Try fewer or simpler words.</CommandEmpty>
              )
            )}
            {!text.trim() && !(props.clear && props.value) && (
              <p className="p-4 text-center text-muted-foreground">
                Type what it is, or the start of a code.
              </p>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
