import type { Metadata } from "next";
import "./globals.css";
import { WalletContextProvider } from "@/components/WalletContextProvider";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  title: "FUTURE Protocol — Own What Comes Next.",
  description:
    "Programmable Future State Asset (FSA-1) infrastructure on Solana. Create, own, transfer, and settle conditional and collateralized claims.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-obsidian text-white antialiased">
        <WalletContextProvider>
          <Navbar />
          <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>
          <footer className="mt-20 border-t border-white/10 py-8">
            <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 text-xs text-silver/60 sm:flex-row sm:items-center sm:px-6">
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-[0.16em] text-white">FUTURE</span>
                <span>· FSA-1 Protocol Infrastructure on Solana</span>
              </div>
              <div className="flex gap-5">
                <a href="/developers" className="hover:text-white">FSA-1 Standard</a>
                <a href="/vaults" className="hover:text-white">Vaults</a>
                <a href="/dashboard" className="hover:text-white">Indexed Stats</a>
              </div>
            </div>
          </footer>
        </WalletContextProvider>
      </body>
    </html>
  );
}
