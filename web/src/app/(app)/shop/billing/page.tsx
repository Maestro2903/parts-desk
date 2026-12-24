import type { Metadata } from "next";
import { BillSetupPage } from "@/components/shop/BillSetupPage";

export const metadata: Metadata = { title: "Bill setup" };

export default function Page() {
  return <BillSetupPage />;
}
