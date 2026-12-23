import type { Metadata } from "next";
import { ShopShell } from "@/components/shop/ShopShell";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ShopShell>{children}</ShopShell>;
}
