"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import {
  Menu,
  X,
  Compass,
  PlusCircle,
  Wallet,
  Landmark,
  Store,
  LayoutDashboard,
  Code2,
  Settings,
  ArrowUpRight,
} from "lucide-react";
import { useNetwork } from "./WalletContextProvider";
import { Logo } from "./Logo";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => <div className="h-10 w-[118px] animate-pulse rounded-xl bg-white/[0.06]" />,
  }
);

const NAV_LINKS = [
  { href: "/explore", label: "Explore", icon: Compass, desc: "Browse FSA-1 series" },
  { href: "/create", label: "Create", icon: PlusCircle, desc: "Issue a new series" },
  { href: "/my-assets", label: "My Assets", icon: Wallet, desc: "Claims in your wallet" },
  { href: "/vaults", label: "Vaults", icon: Landmark, desc: "Collateral reserves" },
  { href: "/marketplace", label: "Marketplace", icon: Store, desc: "Secondary discovery" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, desc: "Protocol activity" },
  { href: "/developers", label: "Developers", icon: Code2, desc: "SDK, programs, API" },
  { href: "/settings", label: "Settings", icon: Settings, desc: "Wallet and network" },
];

const DESKTOP_LINKS = NAV_LINKS.filter((l) => l.href !== "/settings");

export function Navbar() {
  const pathname = usePathname();
  const { network } = useNetwork();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-colors duration-300 ${
        scrolled || open ? "border-white/[0.08] bg-obsidian/80 backdrop-blur-xl" : "border-transparent bg-obsidian/40 backdrop-blur-md"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          <Logo />
          <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Primary">
            {DESKTOP_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`relative rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                  isActive(item.href) ? "text-white" : "text-slate hover:text-white"
                }`}
              >
                {item.label}
                {isActive(item.href) && (
                  <span className="absolute inset-x-3 -bottom-[13px] h-px bg-gradient-to-r from-transparent via-lavender to-transparent" />
                )}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-emerald-300 sm:inline-flex">
            <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
            {network}
          </span>
          <Link
            href="/settings"
            aria-label="Settings"
            className={`hidden h-10 w-10 place-items-center rounded-xl border border-white/[0.08] transition hover:border-lavender/40 hover:text-white xl:grid ${
              isActive("/settings") ? "text-white" : "text-slate"
            }`}
          >
            <Settings className="h-4 w-4" />
          </Link>
          <WalletMultiButton />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.1] bg-white/[0.03] text-silver transition hover:text-white xl:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
          >
            {open ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="h-[calc(100dvh-4rem)] overflow-y-auto border-t border-white/[0.06] bg-obsidian xl:hidden">
          <nav className="mx-auto max-w-7xl px-4 pb-8 pt-4 sm:px-6" aria-label="Mobile">
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-slate">Navigation</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Solana {network}
              </span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {NAV_LINKS.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition ${
                      active
                        ? "border-lavender/35 bg-lavender/10 text-white"
                        : "border-white/[0.06] bg-surface text-silver hover:border-white/[0.14] hover:text-white"
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border ${
                        active ? "border-lavender/30 bg-lavender/15 text-lavender" : "border-white/[0.07] bg-panel text-slate"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{item.label}</span>
                      <span className="block truncate text-[12px] text-slate">{item.desc}</span>
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-slate/60" />
                  </Link>
                );
              })}
            </div>
            <Link href="/create" onClick={() => setOpen(false)} className="btn-accent mt-4 w-full">
              <PlusCircle className="h-4 w-4" />
              Create Future Asset
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
