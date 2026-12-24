"use client";

import { cn } from "cn";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** A password box with a button to show what was typed. */
export function PasswordField({ className, ...props }: React.ComponentProps<"input">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={shown ? "text" : "password"}
        autoCapitalize="none"
        spellCheck={false}
        className={cn(className, "pr-12")}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={shown ? "Hide password" : "Show password"}
        onClick={() => setShown((now) => !now)}
        className="absolute inset-y-0 right-1 my-auto text-muted-foreground"
      >
        {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  );
}
