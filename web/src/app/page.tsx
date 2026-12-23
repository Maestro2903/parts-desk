import { Check, CircleHelp } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ReadingDemo } from "@/components/ReadingDemo";
import { ThemeButton } from "@/components/ThemeButton";
import { Button } from "@/components/ui/button";

export default function Page() {
  return (
    <div className="mx-auto max-w-[70rem] px-5 sm:px-8">
      <header className="flex h-18 items-center justify-between">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo className="size-8" />
          Parts Desk
        </Link>
        <nav className="flex items-center gap-1">
          <ThemeButton />
          <Button asChild variant="ghost">
            <Link href="/shop">Shop side</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="pt-12 pb-14 sm:pt-20">
          <h1 className="text-[2.25rem] leading-[1.08] font-semibold tracking-[-0.03em] sm:text-6xl lg:text-[4.25rem]">
            <span className="block">A chat message in.</span>{" "}
            <span className="block">A checked parts order out.</span>
          </h1>
          <p className="mt-5 max-w-[52ch] text-lg leading-relaxed text-muted-foreground">
            Customers write the way they speak, in Tamil, Hindi or English. Parts Desk finds the
            part, price and stock, and the shop approves every order.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-11 px-5 text-base">
              <Link href="/chat">Order as a customer</Link>
            </Button>
            <Button asChild variant="outline" className="h-11 px-5 text-base">
              <Link href="/shop">Open the shop side</Link>
            </Button>
          </div>
        </section>

        <ReadingDemo />

        <section aria-label="What it does" className="grid gap-x-10 gap-y-12 py-20 md:grid-cols-3">
          <Point
            title="Unsure? It asks one question"
            text="When two parts fit, the customer taps the right one. If it's still unclear, a person at the shop decides."
          >
            <p className="flex items-center gap-2 border-b px-4 py-3 font-medium">
              <CircleHelp className="size-4 text-look" aria-hidden="true" />
              Which side mirror?
            </p>
            <p className="flex items-center justify-between border-b px-4 py-3">
              Left, TVS Jupiter 110
              <span className="size-4 rounded-full border-[1.5px] border-input" />
            </p>
            <p className="flex items-center justify-between bg-accent px-4 py-3 font-medium">
              Right, TVS Jupiter 110
              <span className="grid size-4 place-items-center rounded-full bg-brand text-card">
                <Check className="size-3" strokeWidth={3} />
              </span>
            </p>
          </Point>
          <Point
            title="Prices come from the parts list"
            text="The AI only reads the message. Prices, stock and totals are looked up and added by ordinary code."
          >
            <dl className="divide-y tabular-nums">
              {[
                ["Price each", "₹265"],
                ["Quantity", "2"],
                ["Total", "₹530"],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between px-4 py-3 last:font-semibold">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </Point>
          <Point
            title="Nothing is confirmed without the shop"
            text="Staff can fix a part or a quantity first. The customer hears back in their own language."
          >
            <div className="flex h-full flex-col justify-between bg-paper px-4 py-3 text-ink">
              <p className="flex justify-between font-semibold">
                Order <span className="text-serial tabular-nums">No. 1020</span>
              </p>
              <p lang="ta" className="leading-relaxed">
                ஆர்டர் #1020 உறுதி செய்யப்பட்டது.
              </p>
              <p className="flex items-end justify-between text-xl font-semibold tabular-nums">
                ₹1,325
                <span className="-rotate-6 rounded-sm border-2 border-[#0b6b50] px-2 py-0.5 text-sm font-bold text-[#0b6b50]">
                  Confirmed
                </span>
              </p>
            </div>
          </Point>
        </section>
      </main>

      <footer className="border-t py-8 text-muted-foreground">
        This is a demo. The shop, its parts, prices and customers are all made up.
      </footer>
    </div>
  );
}

function Point(props: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div>
      <div
        aria-hidden="true"
        className="h-[8.75rem] overflow-hidden rounded-xl bg-card shadow-card"
      >
        {props.children}
      </div>
      <h2 className="mt-5 text-lg leading-snug font-semibold">{props.title}</h2>
      <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-muted-foreground">{props.text}</p>
    </div>
  );
}
