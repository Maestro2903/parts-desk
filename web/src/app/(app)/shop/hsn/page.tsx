import type { Metadata } from "next";
import { HsnPage } from "@/components/shop/HsnPage";

export const metadata: Metadata = { title: "HSN codes" };

export default function Page() {
  return <HsnPage />;
}
