"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";

export function ThemeButton({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Switch between light and dark"
      onClick={() => {
        const change = () => flushSync(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"));
        // One picture of the page fades into the other, so every colour changes together.
        if (document.startViewTransition) document.startViewTransition(change);
        else change();
      }}
      className={className}
    >
      <Sun className="hidden dark:block" aria-hidden="true" />
      <Moon className="dark:hidden" aria-hidden="true" />
    </Button>
  );
}
