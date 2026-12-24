import type { Metadata } from "next";
import { TeamPage } from "@/components/shop/TeamPage";

export const metadata: Metadata = { title: "Team" };

export default function Page() {
  return <TeamPage />;
}
