import type { Metadata } from "next";
import { AccountPage } from "@/components/shop/AccountPage";

export const metadata: Metadata = { title: "Your account" };

export default function Page() {
  return <AccountPage />;
}
