import type { Metadata } from "next";
import ShopDesk from "@/components/shop/ShopDesk";

export const metadata: Metadata = {
  title: "Shop counter: Parts Desk",
  description: "Check, fix and approve the orders customers send by chat.",
  robots: { index: false },
};

export default function Page() {
  return <ShopDesk />;
}
