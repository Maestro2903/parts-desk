import type { Metadata } from "next";
import { OrdersPage } from "@/components/shop/OrdersPage";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

export default function Page() {
  return <OrdersPage />;
}
