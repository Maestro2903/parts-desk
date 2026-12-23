import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Parts Desk: order bike parts by message",
  description:
    "Order two-wheeler spare parts by chat in Tamil, Hindi or English. A demo with a made-up shop.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#0b6b50", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <noscript>This chat needs JavaScript. Turn it on and reload the page.</noscript>
      </body>
    </html>
  );
}
