"use client";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/api";

// Pieces with a number belong to that line of the order.
const EXAMPLES: {
  tab: string;
  lang: string;
  text: [string, number?][];
  lines: { name: string; stock: number; qty: number; rate: number }[];
}[] = [
  {
    tab: "Tamil",
    lang: "ta",
    text: [["ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு", 0], [", "], ["ஹாரன் ஒன்று", 1]],
    lines: [
      { name: "Rear Brake Shoe - Honda Activa 6G", stock: 20, qty: 2, rate: 24000 },
      { name: "Horn 12V", stock: 15, qty: 1, rate: 22000 },
    ],
  },
  {
    tab: "Hindi",
    lang: "hi",
    text: [["स्प्लेंडर का क्लच प्लेट 1", 0], [" और "], ["एयर फिल्टर 2", 1], [" चाहिए"]],
    lines: [
      { name: "Clutch Plate Set - Hero Splendor Plus", stock: 24, qty: 1, rate: 66000 },
      { name: "Air Filter - Hero Splendor Plus", stock: 13, qty: 2, rate: 23000 },
    ],
  },
  {
    tab: "Mixed",
    lang: "ta-Latn",
    text: [["anna "], ["pulsar 150 ku brake pad rendu", 0], [" venum, "], ["activa horn 1", 1]],
    lines: [
      { name: "Front Brake Pad - Bajaj Pulsar 150", stock: 14, qty: 2, rate: 32000 },
      { name: "Horn 12V", stock: 15, qty: 1, rate: 22000 },
    ],
  },
];

/** Shows how one message becomes an order: point at a phrase to see the line it turned into. */
export function ReadingDemo() {
  const [tab, setTab] = useState(0);
  const [active, setActive] = useState(0);
  const example = EXAMPLES[tab];
  const message = example.text.map(([piece]) => piece).join("");
  const total = example.lines.reduce((sum, line) => sum + line.qty * line.rate, 0);
  const point = (line: number) => ({ onPointerEnter: () => setActive(line) });
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-flyout">
      <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5 sm:px-4">
        <div
          role="group"
          aria-label="Language of the message"
          className="flex rounded-lg bg-muted p-0.5"
        >
          {EXAMPLES.map((item, index) => (
            <button
              key={item.tab}
              type="button"
              aria-pressed={tab === index}
              onClick={() => {
                setTab(index);
                setActive(0);
              }}
              className={cn(
                "h-8 rounded-md px-3.5 font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                tab === index && "bg-card text-foreground shadow-control",
              )}
            >
              {item.tab}
            </button>
          ))}
        </div>
        <Button asChild variant="ghost" className="max-sm:hidden">
          <Link href={`/chat?say=${encodeURIComponent(message)}`}>
            Send this one yourself
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="thread flex items-center px-5 py-10 sm:px-8 lg:border-r">
          <p
            key={tab}
            lang={example.lang}
            className="animate-rise rounded-[1.375rem] rounded-br-md bg-sent px-5 py-4 text-xl leading-[1.75] sm:text-2xl sm:leading-[1.7]"
          >
            {example.text.map(([piece, line], index) =>
              line === undefined ? (
                <span key={index}>{piece}</span>
              ) : (
                <span
                  key={index}
                  {...point(line)}
                  className={cn(
                    "rounded-md box-decoration-clone px-1 py-0.5 underline decoration-brand/45 decoration-2 underline-offset-[0.3em] transition-colors",
                    active === line && "bg-paper text-ink",
                  )}
                >
                  {piece}
                </span>
              ),
            )}
          </p>
        </div>
        <div key={tab} className="flex animate-rise flex-col p-2 sm:p-3">
          <ul className="flex-1">
            {example.lines.map((line, index) => (
              <li
                key={line.name}
                {...point(index)}
                className={cn(
                  "flex items-center justify-between gap-4 rounded-lg px-3 py-4 transition-colors sm:px-4",
                  active === index && "bg-paper text-ink",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-base leading-snug font-medium">{line.name}</span>
                  <span className={cn("tabular-nums", active !== index && "text-muted-foreground")}>
                    {line.qty} x {rupees(line.rate)}, {line.stock} in stock
                  </span>
                </span>
                <span className="text-base font-medium tabular-nums">
                  {rupees(line.qty * line.rate)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mx-3 flex items-center justify-between gap-4 border-t pt-4 pb-3 sm:mx-4">
            <p className="text-muted-foreground">Waiting for the shop to approve</p>
            <p className="text-2xl font-semibold tabular-nums">{rupees(total)}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
