import type { Metadata } from "next";
import { BillsPage } from "@/components/shop/BillsPage";

export const metadata: Metadata = { title: "Bills" };

export default function Page() {
  return <BillsPage />;
}
