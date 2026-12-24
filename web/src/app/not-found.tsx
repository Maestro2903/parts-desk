import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-card p-6 text-center">
      <Logo className="size-10" />
      <h1 className="text-2xl font-semibold">There's nothing at this address</h1>
      <Button asChild variant="outline" className="h-10">
        <Link href="/">Go to the start</Link>
      </Button>
    </main>
  );
}
