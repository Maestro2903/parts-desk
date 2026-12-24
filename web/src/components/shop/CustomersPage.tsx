"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SearchBox } from "@/components/Catalogue";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { LANGUAGE } from "@/components/shop/OrderSheet";
import { Status } from "@/components/shop/Status";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  loadCustomerOrders,
  loadCustomers,
  rupees,
  when,
  type Customer,
  type CustomerOrder,
} from "@/lib/api";

const SIZE = 25;
const HEAD =
  "sticky top-0 z-10 h-10 bg-card px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]";

export function CustomersPage() {
  return (
    <div className="flex h-full flex-col">
      <PageBar title="Customers" />
      <List />
    </div>
  );
}

const Loading = () => (
  <div role="status" aria-label="Loading customers" className="space-y-2 p-4">
    {Array.from({ length: 8 }, (_, i) => (
      <Skeleton key={i} className="h-11" />
    ))}
  </div>
);

function List() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<{ customers: Customer[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState<Customer | null>(null);
  const turn = useRef(0);

  const load = useCallback(() => {
    const mine = ++turn.current;
    setFailed(false);
    loadCustomers(search, page, SIZE).then(
      (answer) => mine === turn.current && setFound(answer),
      () => mine === turn.current && setFailed(true),
    );
  }, [search, page]);
  useEffect(() => {
    const timer = setTimeout(load, search ? 200 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  return (
    <>
      <div className="shrink-0 border-b px-3 py-2.5 lg:px-4">
        <SearchBox
          value={search}
          onChange={(text) => {
            setSearch(text);
            setPage(1);
          }}
          label="Search customers"
          className="sm:max-w-72"
        />
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto lg:px-1">
        {failed ? (
          <div role="alert" className="space-y-3 p-5">
            <p>The customers didn't load.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !found ? (
          <Loading />
        ) : found.customers.length === 0 ? (
          <p className="p-6 text-center font-medium">
            {search ? `Nobody matches "${search}".` : "Nobody has ordered yet."}
          </p>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th scope="col" className={`${HEAD} w-12 text-right`}>
                  No.
                </th>
                <th scope="col" className={`${HEAD} text-left`}>
                  Customer
                </th>
                <th scope="col" className={`${HEAD} hidden text-left sm:table-cell`}>
                  Phone
                </th>
                <th scope="col" className={`${HEAD} hidden text-left sm:table-cell`}>
                  Writes in
                </th>
                <th scope="col" className={`${HEAD} text-right`}>
                  Orders
                </th>
                <th scope="col" className={`${HEAD} hidden text-right sm:table-cell`}>
                  Spent
                </th>
                <th scope="col" className={`${HEAD} text-right`}>
                  Owes
                </th>
                <th scope="col" className={`${HEAD} hidden text-right sm:table-cell`}>
                  Last order
                </th>
              </tr>
            </thead>
            <tbody>
              {found.customers.map((customer, index) => (
                <tr
                  key={customer.id}
                  onClick={() => setOpened(customer)}
                  className="cursor-pointer tabular-nums [&>td]:h-12 [&>td]:border-b [&>td]:px-3 [&>td]:transition-colors hover:[&>td]:bg-muted/60"
                >
                  <td className="text-right text-muted-foreground">
                    {(page - 1) * SIZE + index + 1}
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setOpened(customer)}
                      className="rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {customer.name}
                    </button>
                  </td>
                  <td className="hidden text-muted-foreground sm:table-cell">
                    {customer.phone ?? "None"}
                  </td>
                  <td className="hidden text-muted-foreground sm:table-cell">
                    {LANGUAGE[customer.language]}
                  </td>
                  <td className="text-right">{customer.orders}</td>
                  <td className="hidden text-right sm:table-cell">
                    {rupees(customer.spent_paise)}
                  </td>
                  <td
                    className={
                      customer.owes_paise
                        ? "text-right font-medium"
                        : "text-right text-muted-foreground"
                    }
                  >
                    {rupees(customer.owes_paise)}
                  </td>
                  <td className="hidden text-right text-muted-foreground sm:table-cell">
                    {when(customer.last_order)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {found && found.total > 0 && (
        <Pager what="customers" page={page} size={SIZE} total={found.total} onPage={setPage} />
      )}
      <Sheet open={opened !== null} onOpenChange={(open) => !open && setOpened(null)}>
        <SheetContent className="w-full gap-0 border-0 p-0 shadow-flyout sm:max-w-md lg:top-2 lg:right-2 lg:bottom-2 lg:h-auto lg:rounded-xl">
          {opened && <Orders customer={opened} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function Orders({ customer }: { customer: Customer }) {
  const [orders, setOrders] = useState<CustomerOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadCustomerOrders(customer.id).then(setOrders, () => setFailed(true));
  }, [customer.id]);
  return (
    <>
      <SheetHeader className="border-b px-5 py-4 pr-12">
        <SheetTitle className="text-lg leading-snug">{customer.name}</SheetTitle>
        <SheetDescription>
          {customer.orders} {customer.orders === 1 ? "order" : "orders"},{" "}
          {rupees(customer.spent_paise)} spent
          {customer.owes_paise > 0 && `, ${rupees(customer.owes_paise)} not paid yet`}. Writes in{" "}
          {LANGUAGE[customer.language]}.
        </SheetDescription>
        {customer.phone && (
          <a
            href={`tel:${customer.phone}`}
            className="w-fit rounded font-medium text-brand tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Call {customer.phone}
          </a>
        )}
      </SheetHeader>
      {failed ? (
        <p role="alert" className="p-5">
          The orders didn't load. Close this and try again.
        </p>
      ) : !orders ? (
        <div role="status" aria-label="Loading orders" className="space-y-2 p-5">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : (
        <ul className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/shop?order=${order.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-2.5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-medium tabular-nums">
                  Order {order.order_no}
                  <span className="ml-2 text-[0.8125rem] font-normal text-muted-foreground">
                    {when(order.created_at)}
                  </span>
                </span>
                <span className="text-right font-medium tabular-nums">
                  {rupees(order.total_paise)}
                </span>
                <span className="truncate text-[0.8125rem] text-muted-foreground">
                  {(order.items ?? []).join(", ")}
                </span>
                <Status status={order.status} plain />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
