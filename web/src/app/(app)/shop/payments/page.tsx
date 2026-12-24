import type { Metadata } from "next";
import { PaymentsPage } from "@/components/shop/PaymentsPage";

export const metadata: Metadata = { title: "Payments" };

export default function Page() {
  return <PaymentsPage />;
}
