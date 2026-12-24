import type { Metadata } from "next";
import { WhatsAppPage } from "@/components/shop/WhatsAppPage";

export const metadata: Metadata = { title: "WhatsApp" };

export default function Page() {
  return <WhatsAppPage />;
}
