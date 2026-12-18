import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { WalletContextProvider } from "@/components/WalletContextProvider";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DevnetHelper } from "@/components/DevnetHelper";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

const SITE_URL = "https://futurelaunch.live";
const DEFAULT_TITLE = "FUTURE Protocol — Claims that settle by their own conditions";
const DEFAULT_DESC =
  "FUTURE Protocol issues FSA-1 claims on Solana. Backed series hold their collateral in program vaults, and conditions decide how each series settles.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | FUTURE Protocol",
  },
  description: DEFAULT_DESC,
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "FUTURE Protocol",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "FUTURE Protocol — Claims that settle by their own conditions.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#090A0C",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${mono.variable}`}>
      <body className="flex min-h-screen flex-col bg-obsidian font-sans text-white antialiased">
        <WalletContextProvider>
          <Navbar />
          <DevnetHelper />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-8 pt-8 sm:px-6 sm:pt-10 lg:px-8">
            {children}
          </main>
          <Footer />
        </WalletContextProvider>
      </body>
    </html>
  );
}
