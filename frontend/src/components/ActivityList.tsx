import Link from "next/link";
import { explorerUrl } from "@/lib/config";
import { formatSol, shortAddress, timeAgo } from "@/lib/format";
import type { Activity } from "@/lib/types";
import { Empty } from "./ui";

const KIND: Record<string, string> = { LAUNCH: "Launched", GRADUATION_READY: "Curve filled", GRADUATED: "Graduated", MIGRATION_FAILED: "Migration failed", FEES_CLAIMED: "Claimed fees" };

export function ActivityList({ items }: { items: Activity[] }) {
  if (!items.length) return <Empty title="No creator activity yet" />;
  return (
    <ul className="divide-y divide-line/70">
      {items.map((a) => (
        <li key={a.signature + a.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-[13px] sm:px-4">
          <span className="text-silver">{KIND[a.kind] ?? a.kind}</span>
          <Link href={"/token/" + a.mint} className="font-mono text-xs hover:text-accent">{a.ticker}</Link>
          {a.amount && a.kind === "FEES_CLAIMED" && <span className="num text-xs text-up">{formatSol(a.amount, { digits: 6 })}</span>}
          <span className="ml-auto flex items-center gap-3 text-xs text-muted">
            <span>{timeAgo(a.timestamp)}</span>
            <a href={explorerUrl("tx", a.signature)} target="_blank" rel="noopener noreferrer" className="num hover:text-accent">{shortAddress(a.signature)} ↗</a>
          </span>
        </li>
      ))}
    </ul>
  );
}
