import type { Metadata } from "next";
import { PayPage } from "@/components/PayPage";

export const metadata: Metadata = {
  title: { absolute: "Your order and bill" },
  robots: { index: false, follow: false },
  // The address is the key to the bill, so it isn't passed on to other sites.
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PayPage token={(await params).token} />;
}
