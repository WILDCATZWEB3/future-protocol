"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { useNetwork } from "./WalletContextProvider";
import { Logo } from "./Logo";
import { SocialIconLinks, SocialMenuLinks } from "./SocialLinks";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => <div className="h-[38px] w-[118px] animate-pulse rounded-[5px] bg-white/[0.06]" />,
  }
);

const NAV_LINKS = [
  { href: "/explore", label: "Explore", desc: "Browse FSA-1 series" },
  { href: "/create", label: "Create", desc: "Issue a new series" },
  { href: "/my-assets", label: "My Assets", desc: "Claims in your wallet" },
  { href: "/vaults", label: "Vaults", desc: "Collateral reserves" },
  { href: "/marketplace", label: "Marketplace", desc: "Secondary listings" },
  { href: "/dashboard", label: "Dashboard", desc: "Protocol activity" },
  { href: "/developers", label: "Developers", desc: "SDK, programs, API" },
  { href: "/settings", label: "Settings", desc: "Wallet and network" },
];

const DESKTOP_LINKS = NAV_LINKS.filter((l) => l.href !== "/settings");

export function Navbar() {
  const pathname = usePathname();
  const { network } = useNetwork();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-obsidian">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-8">
          <Logo />
          <nav className="hidden items-center xl:flex" aria-label="Primary">
            {DESKTOP_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`relative px-3 py-[18px] text-[13px] transition-colors ${
                  isActive(item.href) ? "text-white" : "text-slate hover:text-white"
                }`}
              >
                {item.label}
                {isActive(item.href) && (
                  <span className="absolute inset-x-3 -bottom-px h-px bg-white" />
                )}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <span className="hidden items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-slate sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" />
            {network}
          </span>
          <span className="hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
          <Link
            href="/settings"
            aria-label="Settings"
            className={`hidden h-[38px] w-[38px] place-items-center rounded-[5px] border border-line transition hover:border-[#3a3f48] hover:text-white xl:grid ${
              isActive("/settings") ? "text-white" : "text-slate"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="8" cy="17" r="2" />
            </svg>
          </Link>
          <SocialIconLinks className="hidden md:flex" />
          <span className="hidden h-4 w-px bg-line md:block" aria-hidden="true" />
          <WalletMultiButton />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="grid h-[38px] w-[38px] place-items-center rounded-[5px] border border-line text-silver transition hover:text-white xl:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
          >
            {open ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-line bg-obsidian xl:hidden">
          <nav className="mx-auto max-w-7xl px-4 pb-8 pt-2 sm:px-6" aria-label="Mobile">
            <ul className="divide-y divide-line border-b border-line">
              {NAV_LINKS.map((item, i) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-4 py-4"
                    >
                      <span className="w-6 font-mono text-[11px] tabular-nums text-slate">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[17px] ${active ? "text-white" : "text-silver"}`}>{item.label}</span>
                        <span className="block truncate text-[12.5px] text-slate">{item.desc}</span>
                      </span>
                      {active ? (
                        <span className="h-1.5 w-1.5 bg-white" aria-hidden="true" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4 text-slate/60" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <SocialMenuLinks onNavigate={() => setOpen(false)} />
            <p className="mt-5 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-slate">
              <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" />
              Solana {network}
            </p>
          </nav>
        </div>
      )}
    </header>
  );
}
