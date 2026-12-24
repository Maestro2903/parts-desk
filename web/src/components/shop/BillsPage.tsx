"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppShell";
import { day } from "@/components/BillPaper";
import { SearchBox } from "@/components/Catalogue";
import { TableLoading } from "@/components/Loading";
import { BillPreview } from "@/components/shop/BillPreview";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { billFile, billListFile, hsnListFile, loadBills, rupees, type SavedBill } from "@/lib/api";

const SIZE = 25;
const HEAD =
  "sticky top-0 z-10 h-10 bg-card px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]";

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
  const name = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return Array.from({ length: 12 }, (_, back) => {
    const first = new Date(Date.UTC(year, month - 1 - back, 1));
    return [first.toISOString().slice(0, 7), name.format(first)];
  });
};

type Kind = "all" | "bill" | "credit";

/** Every bill and credit note the shop has made. */
export function BillsPage() {
  const { can } = useApp();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [month, setMonth] = useState("any");
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<{ bills: SavedBill[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [list] = useState(months);
  const [open, setOpen] = useState<number | null>(null);
  const turn = useRef(0);

  const load = useCallback(() => {
    const mine = ++turn.current;
    setFailed(false);
    loadBills(search, kind, month === "any" ? "" : month, page, SIZE).then(
      (answer) => mine === turn.current && setFound(answer),
      () => mine === turn.current && setFailed(true),
    );
  }, [search, kind, month, page]);
  useEffect(() => {
    const timer = setTimeout(load, search ? 200 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const filtered = Boolean(search || kind !== "all" || month !== "any");
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Bills">
        {can("reports") && month !== "any" && (
          <>
            <Button variant="outline" size="sm" asChild>
              <a href={hsnListFile(month)} download title="Table 12 of GSTR-1">
                <Download aria-hidden="true" />
                HSN summary
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={billListFile(month)} download>
                <Download aria-hidden="true" />
                Spreadsheet
              </a>
            </Button>
          </>
        )}
      </PageBar>
      <div className="flex shrink-0 flex-wrap items-center gap-2 min-h-14 border-b px-3 py-1.5 lg:px-4">
        <SearchBox
          value={search}
          onChange={(text) => {
            setSearch(text);
            setPage(1);
          }}
          label="Search bill, order, name or phone"
          className="w-full min-w-40 sm:w-80"
        />
        <Select
          value={kind}
          onValueChange={(value) => {
            setKind(value as Kind);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="Kind" className="flex-1 sm:w-44 sm:flex-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Bills and credit notes</SelectItem>
            <SelectItem value="bill">Bills</SelectItem>
            <SelectItem value="credit">Credit notes</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={month}
          onValueChange={(value) => {
            setMonth(value);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="Month" className="flex-1 sm:w-44 sm:flex-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any month</SelectItem>
            {list.map(([id, label]) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {can("reports") && month === "any" && (
          <p className="text-[0.8125rem] text-muted-foreground max-lg:hidden">
            Pick a month to get its spreadsheet and HSN summary for your accountant.
          </p>
        )}
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto lg:px-1">
        {failed ? (
          <div role="alert" className="space-y-3 p-5">
            <p>The bills didn't load.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !found ? (
          <TableLoading label="Loading bills" />
        ) : found.bills.length === 0 ? (
          <div className="mx-auto max-w-sm space-y-1 p-8 text-center">
            <p className="font-medium">{filtered ? "No bill matches that." : "No bills yet."}</p>
            {!filtered && (
              <p className="text-muted-foreground">
                A bill is made and saved here when an order is fully paid or handed over.
              </p>
            )}
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th scope="col" className={`${HEAD} text-left`}>
                  Number
                </th>
                <th scope="col" className={`${HEAD} text-left`}>
                  Customer
                </th>
                <th scope="col" className={`${HEAD} hidden text-left md:table-cell`}>
                  Order
                </th>
                <th scope="col" className={`${HEAD} hidden text-left sm:table-cell`}>
                  Date
                </th>
                <th scope="col" className={`${HEAD} text-right`}>
                  Amount
                </th>
                <th scope="col" className={`${HEAD} w-12`}>
                  <span className="sr-only">Save</span>
                </th>
              </tr>
            </thead>
            <tbody key={`${kind} ${month} ${page}`} className="animate-in duration-200 fade-in-0">
              {found.bills.map((bill, index) => (
                <tr
                  key={bill.id}
                  onClick={(event) => {
                    if (!(event.target as Element).closest("a, button")) setOpen(index);
                  }}
                  className="cursor-pointer tabular-nums [&>td]:h-13 [&>td]:border-b [&>td]:px-3 [&>td]:transition-colors hover:[&>td]:bg-muted/60"
                >
                  <td>
                    <button
                      type="button"
                      onClick={() => setOpen(index)}
                      className="rounded text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {bill.number}
                    </button>
                    {bill.kind === "credit" && (
                      <span className="block text-[0.8125rem] text-muted-foreground">
                        Credit note
                      </span>
                    )}
                  </td>
                  <td className="wrap-anywhere">{bill.customer_name}</td>
                  <td className="hidden md:table-cell">
                    <Link
                      href={`/shop?order=${bill.order_id}`}
                      className="rounded underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {bill.order_no}
                    </Link>
                  </td>
                  <td className="hidden text-muted-foreground sm:table-cell">
                    {day(bill.created_at)}
                  </td>
                  <td className="text-right font-medium">
                    {bill.kind === "credit" && "-"}
                    {rupees(bill.total_paise)}
                  </td>
                  <td className="px-1!">
                    <Button variant="ghost" size="icon" asChild className="text-muted-foreground">
                      <a
                        href={billFile(bill.order_id, bill.kind)}
                        download={`${bill.number.replaceAll("/", "-")}.pdf`}
                        aria-label={`Save ${bill.number}`}
                      >
                        <Download aria-hidden="true" />
                      </a>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <BillPreview bills={found?.bills ?? []} at={open} onAt={setOpen} orderLink />
      {found && found.total > 0 && (
        <Pager what="bills" page={page} size={SIZE} total={found.total} onPage={setPage} />
      )}
    </div>
  );
}
