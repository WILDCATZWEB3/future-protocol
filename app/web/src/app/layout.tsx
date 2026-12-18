import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { WalletContextProvider } from "@/components/WalletContextProvider";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "FUTURE Protocol: Own What Comes Next",
  description:
    "Programmable Future State Asset (FSA-1) infrastructure on Solana. Create, own, transfer, and settle conditional and collateralized claims.",
  icons: { icon: "/future-mark.png" },
};

export const viewport: Viewport = {
  themeColor: "#06070B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${display.variable} ${mono.variable}`}>
      <body className="flex min-h-screen flex-col bg-obsidian font-sans text-white antialiased">
        <div className="page-backdrop" aria-hidden="true" />
        <WalletContextProvider>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-8 pt-8 sm:px-6 sm:pt-10 lg:px-8">
            {children}
          </main>
          <Footer />
        </WalletContextProvider>
      </body>
    </html>
  );
}
