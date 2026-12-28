import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Footer, Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://futurelaunch.live"),
  title: { default: "FUTURE — Solana token launchpad", template: "%s · FUTURE" },
  description: "Create, launch and trade tokens with FUTURE. Every token has a ticker ending in TURE.",
  applicationName: "FUTURE",
  openGraph: { title: "FUTURE — Solana token launchpad", description: "Create, launch and trade tokens with FUTURE. Every token has a ticker ending in TURE.", siteName: "FUTURE", type: "website" },
  twitter: { card: "summary", title: "FUTURE — Solana token launchpad" },
};
export const viewport: Viewport = { themeColor: "#08090b", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-fg focus:px-3 focus:py-2 focus:text-bg">Skip to content</a>
          <Navbar />
          <main id="main" className="min-w-0 flex-1">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
