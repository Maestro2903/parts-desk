import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Parts Desk: spare parts orders from chat", template: "%s | Parts Desk" },
  description:
    "Customers order bike parts by message in Tamil, Hindi or English. The shop checks and approves every order.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f4f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0d0c" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("sidebar")==="mini")document.documentElement.dataset.sidebar="mini"}catch{}`,
          }}
        />
      </head>
      <body>
        <ThemeProvider attribute="class" disableTransitionOnChange>
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          <Toaster position="bottom-right" mobileOffset={{ bottom: 84 }} />
        </ThemeProvider>
        <noscript>Parts Desk needs JavaScript. Turn it on and reload the page.</noscript>
      </body>
    </html>
  );
}
