"use client";

import { cn } from "cn";
import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SearchBox } from "@/components/Catalogue";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { METHOD, PayStatus } from "@/components/shop/Money";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { billListFile, loadLedger, rupees, when, type Ledger } from "@/lib/api";

const SIZE = 25;
const HEAD =
  "sticky top-0 z-10 h-10 bg-card px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]";
const TABS = [
  { id: "unpaid", label: "To collect", empty: "Nobody owes you money." },
  { id: "paid", label: "Paid", empty: "No payments yet." },
  { id: "returns", label: "Refunds", empty: "No money to return." },
] as const;

/** The last 12 months, newest first, as the server names them: 2026-12. */
const months = () => {
  const [year, month] = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: "Asia/Kolkata",
  })
    .format(new Date())
    .split("-")
    .map(Number);
  return Array.from({ length: 12 }, (_, back) => {
    const day = new Date(Date.UTC(year, month - 1 - back, 1));
    const label = new Intl.DateTimeFormat("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    return [day.toISOString().slice(0, 7), label.format(day)];
  });
};

/** A month's bills and credit notes as a spreadsheet, for the accountant. */
function BillList() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Download aria-hidden="true" />
          Bills
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-60">
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          A spreadsheet for your accountant. Credit notes are minus amounts.
        </DropdownMenuLabel>
        {months().map(([id, label]) => (
          <DropdownMenuItem key={id} asChild>
            <a href={billListFile(id)} download>
              {label}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Who has paid, who hasn't, and what must go back. */
export function PaymentsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("unpaid");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<Ledger | null>(null);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);

  const load = useCallback(() => {
    const mine = ++turn.current;
    setFailed(false);
    loadLedger(tab, search, page, SIZE).then(
      (answer) => mine === turn.current && setFound(answer),
      () => mine === turn.current && setFailed(true),
    );
  }, [tab, search, page]);
  useEffect(() => {
    const timer = setTimeout(load, search ? 200 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const totals = found?.totals;
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Payments">
        <BillList />
      </PageBar>
      <dl className="grid shrink-0 grid-cols-2 border-b">
        {[
          [
            "To collect",
            totals && rupees(totals.unpaid_paise),
            totals && `${totals.unpaid} ${totals.unpaid === 1 ? "order" : "orders"}`,
          ],
          [
            "Received this month",
            totals && rupees(totals.month_paise),
            "Cancelled orders left out",
          ],
        ].map(([label, value, note], index) => (
          <div key={label} className={cn("px-4 py-4 lg:px-5", index && "border-l")}>
            <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-xl font-semibold tabular-nums sm:text-2xl">
              {value ?? <Skeleton className="h-8 w-28" />}
            </dd>
            <dd className="text-[0.8125rem] text-muted-foreground tabular-nums">{note}</dd>
          </div>
        ))}
      </dl>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 pt-2.5 lg:px-4">
        <SearchBox
          value={search}
          onChange={(text) => {
            setSearch(text);
            setPage(1);
          }}
          label="Search customer, order or bill"
          className="sm:order-2 sm:mb-2.5 w-full sm:ml-auto sm:w-80"
        />
        <div role="group" aria-label="Show payments" className="flex gap-4">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => {
                setTab(item.id);
                setPage(1);
                setFound((now) => now && { ...now, orders: [], total: -1 });
              }}
              className={cn(
                "-mb-px h-11 border-b-2 border-transparent text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline",
                tab === item.id && "border-foreground text-foreground",
              )}
            >
              {item.label}
              {item.id === "returns" && Boolean(totals?.refund_due) && (
                <span className="ml-1.5 text-destructive tabular-nums">{totals?.refund_due}</span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto lg:px-1">
        {failed ? (
          <div role="alert" className="space-y-3 p-5">
            <p>The payments didn't load.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !found || found.total < 0 ? (
          <div role="status" aria-label="Loading payments" className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : found.orders.length === 0 ? (
          <p className="p-6 text-center font-medium">
            {search ? `Nothing here matches "${search}".` : TABS.find((t) => t.id === tab)!.empty}
          </p>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th scope="col" className={`${HEAD} text-left`}>
                  Order
                </th>
                <th scope="col" className={`${HEAD} text-left`}>
                  Customer
                </th>
                <th scope="col" className={`${HEAD} hidden text-left md:table-cell`}>
                  Bill
                </th>
                <th scope="col" className={`${HEAD} hidden text-left sm:table-cell`}>
                  {tab === "unpaid" ? "Approved" : "Paid"}
                </th>
                <th scope="col" className={`${HEAD} hidden text-left sm:table-cell`}>
                  {tab === "unpaid" ? "Parts" : tab === "paid" ? "How" : "Status"}
                </th>
                <th scope="col" className={`${HEAD} text-right`}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {found.orders.map((order) => {
                const go = () => router.push(`/shop?order=${order.id}`);
                return (
                  <tr
                    key={order.id}
                    onClick={go}
                    className="cursor-pointer tabular-nums [&>td]:h-12 [&>td]:border-b [&>td]:px-3 [&>td]:transition-colors hover:[&>td]:bg-muted/60"
                  >
                    <td>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          go();
                        }}
                        className="rounded font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {order.order_no}
                      </button>
                    </td>
                    <td className="wrap-anywhere">
                      {order.customer_name}
                      {tab === "returns" && (
                        <span className="block py-0.5 sm:hidden">
                          <PayStatus state={order.state} plain />
                        </span>
                      )}
                    </td>
                    <td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                      {order.bill_no ?? "None yet"}
                    </td>
                    <td className="hidden text-muted-foreground sm:table-cell">
                      {when((tab === "unpaid" ? null : order.paid_at) ?? order.approved_at)}
                    </td>
                    <td className="hidden text-muted-foreground sm:table-cell">
                      {tab === "unpaid" ? (
                        order.handed_over_at ? (
                          "Handed over"
                        ) : (
                          "In the shop"
                        )
                      ) : tab === "paid" ? (
                        METHOD[order.method!]
                      ) : (
                        <PayStatus state={order.state} plain />
                      )}
                    </td>
                    <td className="text-right font-medium">{rupees(order.total_paise)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {found && found.total > 0 && (
        <Pager what="orders" page={page} size={SIZE} total={found.total} onPage={setPage} />
      )}
    </div>
  );
}
