import type { Metadata } from "next";
import { AlertsPage } from "@/components/shop/AlertsPage";

export const metadata: Metadata = { title: "Alerts" };

export default function Page() {
  return <AlertsPage />;
}
