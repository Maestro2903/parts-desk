import type { Metadata } from "next";
import { CHAT_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(CHAT_URL),
  title: { absolute: "Order spare parts | Parts Desk" },
  description: "Order bike spare parts by message in Tamil, Hindi or English.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
