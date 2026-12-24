"use client";

import { cn } from "cn";
import { useSyncExternalStore } from "react";

const never = () => () => {};

/** The keys for a button or menu item: ⌘K on a Mac, Ctrl K elsewhere. Hidden on touch screens. */
export function Shortcut(props: { keys: string; mod?: boolean; className?: string }) {
  const mac = useSyncExternalStore(
    never,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => true,
  );
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "font-sans text-xs leading-none font-normal opacity-65 pointer-coarse:hidden",
        props.className,
      )}
    >
      {props.mod && (mac ? (props.keys.length > 1 ? "⌘ " : "⌘") : "Ctrl ")}
      {props.keys}
    </kbd>
  );
}
