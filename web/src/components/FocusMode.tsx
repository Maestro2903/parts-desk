"use client";

import { useEffect } from "react";

/**
 * Browsers draw a focus ring on what was clicked with the mouse as soon as any key is pressed, even
 * the keys of a screenshot. This marks the page while the mouse is in use, and the styles hide the
 * ring until someone presses Tab.
 */
export function FocusMode() {
  useEffect(() => {
    const root = document.documentElement;
    const mouse = () => {
      root.dataset.mouse = "";
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Tab") delete root.dataset.mouse;
    };
    window.addEventListener("pointerdown", mouse, true);
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("pointerdown", mouse, true);
      window.removeEventListener("keydown", keys, true);
    };
  }, []);
  return null;
}
