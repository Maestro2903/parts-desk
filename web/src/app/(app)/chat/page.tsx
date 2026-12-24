import type { Metadata } from "next";
import Chat from "@/components/Chat";

export const metadata: Metadata = { title: "Order by chat" };

export default function Page() {
  return <Chat />;
}
