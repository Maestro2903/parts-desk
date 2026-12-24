"use client";

import { cn } from "cn";
import { useLayoutEffect, useRef } from "react";

const CHOSEN = '[aria-pressed="true"], [aria-current="page"]';

/**
 * The highlight behind the chosen tab or link. It slides to the next one instead of jumping.
 * Put it first in a `relative` group whose buttons are `relative` too.
 */
export function Glide({ className }: { className: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const mark = ref.current;
    const group = mark?.parentElement;
    if (!mark || !group) return;
    let placed = false;
    const place = () => {
      const chosen = group.querySelector(CHOSEN);
      const to = chosen?.getBoundingClientRect();
      if (!to?.width) {
        mark.style.opacity = "0";
        placed = false;
        return;
      }
      const from = group.getBoundingClientRect();
      // The first time it is just there. After that it slides.
      mark.style.transitionDuration = placed ? "" : "0s";
      mark.style.opacity = "1";
      mark.style.width = `${to.width}px`;
      mark.style.height = `${to.height}px`;
      mark.style.transform = `translate(${to.left - from.left - group.clientLeft}px, ${to.top - from.top - group.clientTop}px)`;
      placed = true;
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(group);
    // Another tab was chosen, or a count changed how wide one is.
    const change = new MutationObserver(place);
    change.observe(group, {
      attributeFilter: ["aria-pressed", "aria-current"],
      characterData: true,
      childList: true,
      subtree: true,
    });
    return () => {
      size.disconnect();
      change.disconnect();
    };
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-0 left-0 opacity-0 transition-[transform,width,height] duration-250 ease-out",
        className,
      )}
    />
  );
}
