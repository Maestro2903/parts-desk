import type { Metadata } from "next";
import { CustomersPage } from "@/components/shop/CustomersPage";

export const metadata: Metadata = { title: "Customers", robots: { index: false } };

export default function Page() {
  return <CustomersPage />;
}
