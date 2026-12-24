"use client";

import { useRef } from "react";

const DIALOG = "[role=dialog], [role=alertdialog]";

// What had the focus last on the page itself. A box inside a dialog can take the focus before the
// dialog says it is open.
let onPage: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", ({ target }) => {
    if (target instanceof HTMLElement && !target.closest(DIALOG)) onPage = target;
  });
}

/** Closing a dialog puts the keyboard back where it was. Radix only does so for its own triggers. */
export function useFocusBack() {
  const from = useRef<HTMLElement | null>(null);
  return {
    onOpen: (content: EventTarget | null) => {
      const now = document.activeElement;
      const inside = content instanceof Node && content.contains(now);
      from.current = now instanceof HTMLElement && now !== document.body && !inside ? now : onPage;
    },
    onClose: (event: Event) => {
      if (event.defaultPrevented || !from.current?.isConnected) return;
      event.preventDefault();
      from.current.focus({ preventScroll: true });
    },
  };
}
