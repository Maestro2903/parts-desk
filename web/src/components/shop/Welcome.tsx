import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { sendMessage } from "@/lib/api";

/** Shown on the orders screen to someone who has no orders yet and isn't staff. */
export function Welcome() {
  const { retry, account } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sample = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendMessage(
        0,
        crypto.randomUUID(),
        "anna pulsar 150 ku brake pad rendu venum, activa horn 1",
      );
      await retry();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h2 className="text-2xl leading-tight font-semibold text-balance">
          Approve an order from the shop's side
        </h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
          Start with a sample order, or send your own from the customer chat. You'll only see your
          own demo orders here.
        </p>
        {error && (
          <p role="alert" className="mt-4 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button disabled={busy} onClick={() => void sample()} className="h-10">
            {busy ? "Making the order" : "Use a sample order"}
          </Button>
          <Button asChild variant="outline" className="h-10">
            <Link href="/chat">Open the customer chat</Link>
          </Button>
          <Button variant="ghost" onClick={account} className="h-10">
            Staff sign in
          </Button>
        </div>
      </div>
    </main>
  );
}
