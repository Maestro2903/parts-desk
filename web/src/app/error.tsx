"use client";

import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";

export default function Broken({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-card p-6 text-center">
      <Logo className="size-10" />
      <h1 className="mt-1 text-2xl font-semibold">This page stopped working</h1>
      <p className="text-muted-foreground">Nothing you saved is lost.</p>
      <div className="mt-2 flex gap-2">
        <Button onClick={reset} className="h-10">
          Try again
        </Button>
        <Button variant="outline" onClick={() => window.location.reload()} className="h-10">
          Reload
        </Button>
      </div>
    </main>
  );
}
