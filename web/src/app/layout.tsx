import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "next-themes";
import { BrowserColour } from "@/components/BrowserColour";
import { FocusMode } from "@/components/FocusMode";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Parts Desk", template: "%s | Parts Desk" },
  description:
    "Customers order bike parts by message in Tamil, Hindi or English. The shop checks and approves every order.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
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
        <FocusMode />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          disableTransitionOnChange
        >
          <BrowserColour />
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          <Toaster position="top-center" offset={{ top: 64 }} mobileOffset={{ top: 64 }} />
        </ThemeProvider>
        <noscript>Parts Desk needs JavaScript. Turn it on and reload the page.</noscript>
      </body>
    </html>
  );
}
