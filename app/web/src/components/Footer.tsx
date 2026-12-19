import React from "react";
import Link from "next/link";
import { Github, BookOpen, ExternalLink } from "lucide-react";
import { PROGRAM_IDS, explorerAccountUrl } from "@/lib/api";
import { LogoMark } from "./Logo";
import { SocialButtonLinks } from "./SocialLinks";
import { TokenCA } from "./TokenCA";

const COLS = [
  {
    title: "Protocol",
    links: [
      { href: "/explore", label: "Explore series" },
      { href: "/create", label: "Create asset" },
      { href: "/vaults", label: "Collateral vaults" },
      { href: "/marketplace", label: "Marketplace" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/my-assets", label: "My assets" },
      { href: "/dashboard", label: "Dashboard" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-20 border-t border-line bg-obsidian">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <div className="flex items-center gap-2.5">
              <LogoMark className="h-8 w-8 text-white" />
              <span className="font-display text-[15px] font-semibold tracking-[0.14em] text-white">FUTURE</span>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate">
              FUTURE Protocol issues FSA-1 claims on Solana. Backed series keep their collateral in a
              program vault, and each series settles according to the conditions set when it was created.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <a
                href="https://github.com/WILDCATZWEB3/future-protocol"
                target="_blank"
                rel="noreferrer"
                className="btn-secondary btn-sm"
              >
                <Github className="h-4 w-4" /> GitHub
              </a>
              <a
                href="https://api.futurelaunch.live/docs"
                target="_blank"
                rel="noreferrer"
                className="btn-secondary btn-sm"
              >
                <BookOpen className="h-4 w-4" /> API docs
              </a>
            </div>
            <SocialButtonLinks className="mt-3" />
            <TokenCA className="mt-5" />
          </div>

          {COLS.map((col) => (
            <div key={col.title} className="md:col-span-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate">{col.title}</p>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-sm text-silver/85 transition hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="md:col-span-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate">Developers</p>
            <ul className="mt-4 space-y-2.5">
              <li>
                <Link href="/developers" className="text-sm text-silver/85 transition hover:text-white">
                  FSA-1 standard
                </Link>
              </li>
              {(
                [
                  ["future_core", PROGRAM_IDS.core],
                  ["future_vault", PROGRAM_IDS.vault],
                  ["future_registry", PROGRAM_IDS.registry],
                ] as const
              ).map(([name, id]) => (
                <li key={name}>
                  <a
                    href={explorerAccountUrl(id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-silver/80 transition hover:text-white"
                  >
                    {name}
                    <span className="text-slate">
                      {id.slice(0, 4)}…{id.slice(-4)}
                    </span>
                    <ExternalLink className="h-3 w-3 text-slate" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-line pt-6 text-xs text-slate sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} FUTURE Protocol. FSA-1 on Solana.</p>
          <p className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" />
            Running on Solana Devnet. Devnet assets have no real-world value.
          </p>
        </div>
      </div>
    </footer>
  );
}
