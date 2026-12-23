"use client";

import { cn } from "cn";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { CATEGORIES } from "@/components/categories";
import { LANGUAGE } from "@/components/shop/OrderSheet";
import { useShop } from "@/components/shop/ShopShell";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSummary, rupees, type Summary } from "@/lib/api";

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

export function OverviewPage() {
  const { setWaiting, scope } = useShop();
  const [data, setData] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [measure, setMeasure] = useState<"value" | "orders">("value");

  const load = () => {
    setFailed(false);
    loadSummary().then(setData, () => setFailed(true));
  };
  useEffect(load, []);
  useEffect(() => {
    if (data && scope === "shop") setWaiting(data.totals.waiting);
  }, [data, scope, setWaiting]);

  if (failed) {
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-4 p-6">
        <p>The figures didn't load.</p>
        <Button variant="outline" onClick={load}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div
        role="status"
        aria-label="Loading figures"
        className="mx-auto max-w-5xl space-y-6 p-5 sm:p-8"
      >
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-96 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    );
  }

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
      label: "Sales, 7 days",
      value: rupees(totals.value_7d),
      note: `${rupees(totals.value_prev_7d)} the 7 days before`,
    },
    {
      id: "orders" as const,
      label: "Confirmed, 7 days",
      value: String(totals.confirmed_7d),
      note: "approved by the shop",
    },
  ];

  return (
    <main className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl p-5 sm:p-8">
        <h1 className="text-2xl leading-tight font-semibold">Overview</h1>

        <section
          aria-label="Sales and orders"
          className="mt-6 overflow-hidden rounded-2xl shadow-card"
        >
          <div className="grid grid-cols-2 border-b md:grid-cols-4 md:divide-x">
            {metrics.map((metric) => (
              <button
                key={metric.id}
                type="button"
                aria-pressed={measure === metric.id}
                onClick={() => setMeasure(metric.id)}
                className={cn(
                  "relative flex flex-col items-start justify-start px-5 py-4 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent",
                  measure === metric.id &&
                    "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground",
                )}
              >
                <Metric {...metric} />
              </button>
            ))}
            <Link
              href="/shop"
              className="px-5 py-4 transition-colors outline-none hover:bg-accent focus-visible:bg-accent max-md:border-t"
            >
              <Metric
                label="Waiting now"
                value={String(totals.waiting)}
                note={totals.needs_look ? `${totals.needs_look} need a look` : "none need a look"}
              />
            </Link>
            <div className="px-5 py-4 max-md:border-t">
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
            <h2 className="font-medium">Best sellers, last 30 days</h2>
            {data.top_parts.length === 0 ? (
              <p className="mt-3 text-muted-foreground">Confirmed orders will show up here.</p>
            ) : (
              <ul className="mt-4 space-y-3.5">
                {data.top_parts.map((part) => (
                  <li key={part.name}>
                    <p className="flex justify-between gap-4">
                      <span className="truncate">{part.name}</span>
                      <span className="shrink-0 font-medium tabular-nums">{part.qty} sold</span>
                    </p>
                    <span
                      className="mt-1.5 block h-1.5 rounded-full bg-brand"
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
                href="/shop/stock?low=1"
                className="text-[0.8125rem] font-medium text-brand underline-offset-4 hover:underline"
              >
                See all
              </Link>
            </div>
            {data.low_stock.length === 0 ? (
              <p className="mt-3 text-muted-foreground">Every part has more than 3 in stock.</p>
            ) : (
              <ul className="mt-2.5 divide-y">
                {data.low_stock.map((part) => {
                  const Icon = CATEGORIES[part.category].icon;
                  return (
                    <li key={part.id} className="flex items-center gap-3 py-2">
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{part.name}</span>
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

        <div className="mt-6 space-y-1 text-[0.8125rem] text-muted-foreground tabular-nums">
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
          {data.model && (
            <p>
              The AI read {data.model.calls} messages in the last 7 days for $
              {data.model.cost_usd.toFixed(4)}, usually in{" "}
              {(data.model.latency_ms / 1000).toFixed(1)} sec. {data.model.failed} failed.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

function Metric(props: { label: string; value: string; note: string }) {
  return (
    <>
      <span className="block text-[0.8125rem] text-muted-foreground">{props.label}</span>
      <span className="mt-1.5 block text-2xl leading-tight font-semibold tracking-tight">
        {props.value}
      </span>
      <span className="mt-1 block text-[0.8125rem] text-muted-foreground">{props.note}</span>
    </>
  );
}
