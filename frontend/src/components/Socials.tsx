import { safeUrl } from "@/lib/format";
import type { Links } from "@/lib/types";

export function Socials({ links }: { links: Links }) {
  const all = [
    links.website && { label: "Website", url: links.website },
    links.twitter && { label: "X", url: links.twitter },
    links.telegram && { label: "Telegram", url: links.telegram },
    ...(Array.isArray(links.social) ? links.social : []),
  ].flatMap((l) => { const u = l && safeUrl(l.url); return l && u ? [{ label: l.label, url: u }] : []; });
  if (!all.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((l) => <a key={l.label + l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="rounded-[3px] border border-line-strong px-2 py-0.5 text-xs text-silver hover:border-accent hover:text-fg">{l.label}</a>)}
    </div>
  );
}
