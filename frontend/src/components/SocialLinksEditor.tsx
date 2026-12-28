"use client";
import type { SocialLink } from "@/lib/types";
import { Button, Icon, Input } from "./ui";

export function SocialLinksEditor({ value, onChange }: { value: SocialLink[]; onChange: (v: SocialLink[]) => void }) {
  const set = (i: number, patch: Partial<SocialLink>) => onChange(value.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {value.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[140px_1fr_auto]">
          <Input aria-label="Link label" placeholder="Discord" maxLength={30} value={l.label} onChange={(e) => set(i, { label: e.target.value })} className="col-span-2 sm:col-span-1" />
          <Input aria-label="Link URL" placeholder="https://" type="url" maxLength={300} value={l.url} onChange={(e) => set(i, { url: e.target.value })} />
          <Button variant="ghost" aria-label="Remove link" onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="trash" /></Button>
        </div>
      ))}
      {value.length < 5 && <Button size="sm" variant="ghost" onClick={() => onChange([...value, { label: "", url: "" }])}><Icon name="plus" className="size-3.5" />Add social link</Button>}
    </div>
  );
}
