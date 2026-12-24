"use client";

import NumberFlow from "@number-flow/react";
import { Glide } from "@/components/Glide";
import { cn } from "cn";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppShell";
import { FiguresLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { CATEGORIES } from "@/components/categories";
import { LANGUAGE } from "@/components/shop/OrderSheet";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { loadSummary, rupees, type Range, type Summary } from "@/lib/api";

const dayName = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

const duration = (seconds: number | null) => {
  if (seconds === null) return "None yet";
  if (seconds < 60) return `${seconds} sec`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} hours`;
};

/** How this period compares with the one before it, in words. */
const compared = (now: number, before: number, days: number) => {
  if (!before) return `nothing in the ${days} days before`;
  const change = Math.round((now / before - 1) * 100);
  if (!change) return `same as the ${days} days before`;
  return `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than the ${days} days before`;
};

export function OverviewPage() {
  const { setWaiting } = useApp();
  const [range, setRange] = useState<Range>(14);
  const [data, setData] = useState<{ range: Range; found: Summary } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let old = false;
    setFailed(false);
    loadSummary(range).then(
      (found) => !old && setData({ range, found }),
      () => !old && setFailed(true),
    );
    return () => {
      old = true;
    };
  }, [range]);
  useEffect(load, [load]);
  useEffect(() => {
    if (data) setWaiting(data.found.totals.waiting);
  }, [data, setWaiting]);

  return (
    <div className="flex h-full flex-col">
      <PageBar title="Overview">
        <div
          role="group"
          aria-label="Days to show"
          className="relative flex rounded-lg bg-muted p-0.5"
        >
          <Glide className="rounded-md bg-card shadow-control" />
          {([7, 14, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              aria-label={`${days} days`}
              aria-pressed={range === days}
              onClick={() => setRange(days)}
              className={cn(
                "relative h-7 rounded-md px-2.5 text-[0.8125rem] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                range === days && "text-foreground",
              )}
            >
              {days}
              <span className="max-sm:hidden"> days</span>
              <span className="sm:hidden" aria-hidden="true">
                d
              </span>
            </button>
          ))}
        </div>
      </PageBar>
      {failed ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <p>The figures didn't load.</p>
          <Button variant="outline" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <FiguresLoading />
      ) : (
        <Figures data={data.found} range={data.range} />
      )}
    </div>
  );
}

function Figures({ data, range }: { data: Summary; range: Range }) {
  const [measure, setMeasure] = useState<"value" | "orders">("value");
  const { totals } = data;
  const days = data.days.map((day) => ({
    name: dayName.format(new Date(day.day)),
    value: measure === "value" ? day.value_paise / 100 : day.confirmed,
  }));
  const label = (value: number) => (measure === "value" ? rupees(value * 100) : `${value} orders`);
  // Round the top of the scale to a clean number, with even steps below it.
  const peak = Math.max(4, ...days.map((day) => day.value));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const step =
    unit * [1, 2, 2.5, 5, 10].find((n) => n * unit * 4 >= peak && (n !== 2.5 || unit > 1))!;
  const most = Math.max(1, ...data.top_parts.map((part) => part.qty));
  const written = data.languages.reduce((sum, item) => sum + item.n, 0);
  const metrics = [
    {
      id: "value" as const,
      label: "Sales",
      value: totals.value_paise / 100,
      money: true,
      note: compared(totals.value_paise, totals.value_before_paise, range),
    },
    {
      id: "orders" as const,
      label: "Confirmed orders",
      value: totals.confirmed,
      note: compared(totals.confirmed, totals.confirmed_before, range),
    },
  ];

  return (
    <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl p-4 sm:p-6">
        <section aria-label="Sales and orders" className="overflow-hidden rounded-2xl shadow-card">
          <div className="relative grid grid-cols-2 border-b lg:grid-cols-5 lg:divide-x">
            <Glide className="z-10 border-x-0 border-b-2 border-foreground" />
            {metrics.map((metric) => (
              <button
                key={metric.id}
                type="button"
                aria-pressed={measure === metric.id}
                onClick={() => setMeasure(metric.id)}
                className={cn(
                  "relative flex flex-col items-start justify-start px-5 py-4 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent",
                )}
              >
                <Metric {...metric} />
              </button>
            ))}
            <Link
              href="/shop"
              className="px-5 py-4 transition-colors outline-none hover:bg-accent focus-visible:bg-accent max-lg:border-t"
            >
              <Metric
                label="Waiting now"
                value={totals.waiting}
                note={totals.needs_look ? `${totals.needs_look} need a look` : "none need a look"}
              />
            </Link>
            <Link
              href="/shop/payments"
              className="px-5 py-4 transition-colors outline-none hover:bg-accent focus-visible:bg-accent max-lg:border-t"
            >
              <Metric
                label="To collect"
                value={totals.unpaid_paise / 100}
                money
                note={totals.unpaid === 1 ? "1 order not paid" : `${totals.unpaid} orders not paid`}
              />
            </Link>
            <div className="px-5 py-4 max-lg:col-span-2 max-lg:border-t">
              <Metric
                label="Usual time to approve"
                value={duration(totals.approve_seconds)}
                note="from chat to confirmed"
              />
            </div>
          </div>
          <div className="px-3 pt-5 pb-3 sm:px-5">
            <h2 className="px-2 font-medium">
              {measure === "value" ? "Sales by order day" : "Confirmed orders by order day"}
            </h2>
            <ChartContainer
              config={{ value: { label: "Value", color: "var(--brand)" } }}
              className="mt-4 aspect-auto h-60 w-full"
            >
              <BarChart data={days} accessibilityLayer margin={{ left: 0, right: 8, top: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: "var(--muted-foreground)" }}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  minTickGap={28}
                />
                <YAxis
                  width={52}
                  tick={{ fill: "var(--muted-foreground)" }}
                  tickLine={false}
                  axisLine={false}
                  ticks={[0, 1, 2, 3, 4].map((n) => n * step)}
                  domain={[0, step * 4]}
                  tickFormatter={(value: number) =>
                    measure === "value" ? `₹${compact.format(value)}` : String(value)
                  }
                />
                <ChartTooltip
                  cursor={{ fill: "var(--accent)" }}
                  content={({ active, payload }) =>
                    active && payload?.[0] ? (
                      <div className="rounded-lg bg-popover px-3 py-2 shadow-flyout">
                        <p className="text-muted-foreground">{payload[0].payload.name}</p>
                        <p className="text-sm font-semibold tabular-nums">
                          {label(Number(payload[0].value))}
                        </p>
                      </div>
                    ) : null
                  }
                />
                <Bar
                  dataKey="value"
                  fill="var(--color-value)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                  animationDuration={350}
                />
              </BarChart>
            </ChartContainer>
            <table className="sr-only">
              <caption>{measure === "value" ? "Sales by day" : "Confirmed orders by day"}</caption>
              <tbody>
                {days.map((day) => (
                  <tr key={day.name}>
                    <th scope="row">{day.name}</th>
                    <td>{label(day.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <section className="rounded-2xl p-5 shadow-card">
            <h2 className="font-medium">Best sellers</h2>
            {data.top_parts.length === 0 ? (
              <p className="mt-3 text-muted-foreground">Confirmed orders will show up here.</p>
            ) : (
              <ul className="mt-4 space-y-3.5">
                {data.top_parts.map((part) => (
                  <li key={part.id}>
                    <p className="flex justify-between gap-4">
                      <Link
                        href={`/shop/stock?part=${part.id}`}
                        className="truncate rounded outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {part.name}
                      </Link>
                      <span className="shrink-0 font-medium tabular-nums">{part.qty} sold</span>
                    </p>
                    <span
                      className="mt-1.5 block h-1.5 origin-left animate-grow rounded-full bg-brand transition-[width] duration-400 ease-out"
                      style={{ width: `${(part.qty / most) * 100}%` }}
                      aria-hidden="true"
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-2xl p-5 shadow-card">
            <div className="flex items-baseline justify-between">
              <h2 className="font-medium">Running low</h2>
              <Link
                href="/shop/stock?level=low"
                className="text-[0.8125rem] font-medium text-brand underline-offset-4 hover:underline"
              >
                See all
              </Link>
            </div>
            {data.low_stock.length === 0 ? (
              <p className="mt-3 text-muted-foreground">No part is running low.</p>
            ) : (
              <ul className="mt-2.5 divide-y">
                {data.low_stock.map((part) => {
                  const Icon = CATEGORIES[part.category].icon;
                  return (
                    <li key={part.id} className="flex items-center gap-3 py-2">
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <Link
                        href={`/shop/stock?part=${part.id}`}
                        className="min-w-0 flex-1 truncate rounded outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {part.name}
                      </Link>
                      <span
                        className={cn(
                          "shrink-0 font-medium tabular-nums",
                          !part.stock_qty && "text-destructive",
                        )}
                      >
                        {part.stock_qty ? `${part.stock_qty} left` : "Out of stock"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="mt-5 space-y-1 text-[0.8125rem] text-muted-foreground tabular-nums">
          {data.has_samples && (
            <p>Older orders are made-up samples, added so this page has something to show.</p>
          )}
          {written > 0 && (
            <p>
              Customers wrote in{" "}
              {data.languages
                .map(
                  (item) => `${LANGUAGE[item.language]} ${Math.round((item.n / written) * 100)}%`,
                )
                .join(", ")}
              .
            </p>
          )}
          <p>
            The AI read {data.model.calls} messages in the last {range} days for $
            {data.model.cost_usd.toFixed(4)}, usually in {(data.model.latency_ms / 1000).toFixed(1)}{" "}
            sec. {data.model.failed} failed.
          </p>
        </div>
      </div>
    </main>
  );
}

function Metric(props: { label: string; value: number | string; money?: boolean; note: string }) {
  return (
    <>
      <span className="block text-[0.8125rem] text-muted-foreground">{props.label}</span>
      <span className="mt-1 flex h-9 items-center text-2xl leading-none font-semibold tracking-tight tabular-nums">
        {typeof props.value === "string" ? (
          props.value
        ) : (
          <NumberFlow
            value={props.value}
            locales="en-IN"
            format={
              props.money
                ? {
                    style: "currency",
                    currency: "INR",
                    maximumFractionDigits: 2,
                    trailingZeroDisplay: "stripIfInteger",
                  }
                : undefined
            }
          />
        )}
      </span>
      <span className="mt-1 block text-[0.8125rem] text-muted-foreground">{props.note}</span>
    </>
  );
}
