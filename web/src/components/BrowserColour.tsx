"use client";

import { useTheme } from "next-themes";

/** Colours the bar around the page on phones to match the theme that was picked. */
export function BrowserColour() {
  const { resolvedTheme } = useTheme();
  return <meta name="theme-color" content={resolvedTheme === "dark" ? "#0a0a0a" : "#f2f4f3"} />;
}
