"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatInt, formatSol, isAddress, shortAddress, timeAgo } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import type { Creator, SocialLink } from "@/lib/types";
import { HOSTS, IMAGE_TYPES, readImage, socialError, urlError } from "@/lib/validate";
import { ActivityList } from "@/components/ActivityList";
import { ReportButton } from "@/components/ReportButton";
import { SocialLinksEditor } from "@/components/SocialLinksEditor";
import { Socials } from "@/components/Socials";
import { TokenImage } from "@/components/TokenImage";
import { TokenTable } from "@/components/TokenList";
import { useAppWallet } from "@/components/WalletProvider";
import { Address, Button, Empty, ErrorState, Field, Input, LinkButton, LoadingRows, Modal, Notice, Panel, Stat, StatStrip, Textarea } from "@/components/ui";

export function CreatorView({ wallet }: { wallet: string }) {
  const w = useAppWallet();
  const valid = isAddress(wallet);
  const res = useResource(valid ? (s) => api.creator(wallet, s) : null, [wallet]);
  const [editing, setEditing] = useState(false);
  const c = res.data;
  const owner = w.address === wallet;
  if (!valid) return <div className="container-x py-16"><Empty title="That isn't a valid wallet address" /></div>;
  if (res.error && !c) return <div className="container-x py-16"><ErrorState error={res.error} retry={res.reload} /></div>;
  if (!c) return <div className="container-x py-8"><LoadingRows rows={6} /></div>;

  return (
    <div className="container-x space-y-4 pt-6">
      <header className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <TokenImage src={c.avatarUrl} ticker={c.username ?? c.wallet} size={64} round />
          <div className="min-w-0 space-y-1.5">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{c.username ?? shortAddress(c.wallet, 6)}</h1>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted"><Address value={c.wallet} n={6} />{c.joinedAt && <span>First seen {formatDate(c.joinedAt)}</span>}</div>
            {c.bio ? <p className="max-w-2xl whitespace-pre-line break-words text-[13px] text-silver">{c.bio}</p> : <p className="text-[13px] text-muted">No bio yet.</p>}
            <Socials links={c.links} />
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          {owner ? <Button variant="primary" size="sm" onClick={() => setEditing(true)}>Edit profile</Button> : c.joinedAt && <ReportButton wallet={c.wallet} label="Report wallet" />}
        </div>
      </header>
      <StatStrip>
        <Stat label="Tokens launched" value={formatInt(c.stats.tokensLaunched)} />
        <Stat label="Graduated" value={formatInt(c.stats.tokensGraduated)} />
        <Stat label="Total volume" value={formatSol(c.stats.totalVolume)} />
        <Stat label="Total trades" value={formatInt(c.stats.totalTrades)} />
        <Stat label="Creator fees earned" value={formatSol(c.stats.creatorFeesEarned, { digits: 4 })} sub={formatSol(c.stats.creatorFeesClaimable, { digits: 4 }) + " claimable"} className="col-span-2 lg:col-span-1" />
      </StatStrip>
      <Panel title="Launched tokens" bodyClassName="">
        {c.tokens.length ? <TokenTable tokens={c.tokens} /> : <Empty title="No tokens launched" action={owner && <LinkButton href="/launch" size="sm" variant="primary">Launch a token</LinkButton>} />}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Verified launch activity" bodyClassName=""><ActivityList items={c.activity} /></Panel>
        <Panel title="Graduation history" bodyClassName="">
          {c.graduations.length ? (
            <ul className="divide-y divide-line/70">
              {c.graduations.map((g) => (
                <li key={g.mint} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px] sm:px-4">
                  <Link href={"/token/" + g.mint} className="font-mono text-xs hover:text-accent">{g.ticker}</Link>
                  <span className="text-xs text-muted">{g.destination} · {timeAgo(g.graduatedAt)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty title="No graduations yet" />}
        </Panel>
      </div>
      {editing && owner && <EditProfile c={c} onClose={() => setEditing(false)} onSaved={(n) => { res.setData(n); setEditing(false); }} />}
    </div>
  );
}

function EditProfile({ c, onClose, onSaved }: { c: Creator; onClose: () => void; onSaved: (c: Creator) => void }) {
  const w = useAppWallet();
  const [f, setF] = useState({ username: c.username ?? "", avatarUrl: c.avatarUrl ?? "", bio: c.bio ?? "", website: c.links.website ?? "", twitter: c.links.twitter ?? "", telegram: c.links.telegram ?? "" });
  const [social, setSocial] = useState<SocialLink[]>(Array.isArray(c.links.social) ? c.links.social : []);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const errs = {
    username: f.username && !/^[a-zA-Z0-9_]{3,20}$/.test(f.username.trim()) ? "3 to 20 letters, digits or underscores" : null,
    avatarUrl: urlError(f.avatarUrl), website: urlError(f.website), twitter: urlError(f.twitter, HOSTS.twitter), telegram: urlError(f.telegram, HOSTS.telegram), social: socialError(social),
  };
  const invalid = Object.values(errs).some(Boolean);
  const upload = async (x?: File) => {
    if (!x) return;
    setUploading(true); setError(null);
    try { const r = await api.uploadImage(await readImage(x)); setF((p) => ({ ...p, avatarUrl: r.url })); } catch (e) { setError(errorMessage(e)); } finally { setUploading(false); }
  };
  const save = async () => {
    setBusy(true); setError(null);
    const n = (v: string) => v.trim() || null;
    try {
      const next = await w.withSession((t) => api.updateCreator(c.wallet, {
        username: n(f.username), avatarUrl: n(f.avatarUrl), bio: n(f.bio), website: n(f.website), twitter: n(f.twitter), telegram: n(f.telegram),
        socialLinks: social.map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
      }, t));
      onSaved(next);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Edit profile" wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!invalid) save(); }}>
        <div className="flex items-center gap-3">
          <TokenImage src={f.avatarUrl} ticker={f.username || c.wallet} size={52} round />
          <Button size="sm" loading={uploading} onClick={() => file.current?.click()}>Upload avatar</Button>
          {f.avatarUrl && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, avatarUrl: "" })}>Remove</Button>}
          <input ref={file} type="file" accept={IMAGE_TYPES.join(",")} className="hidden" aria-label="Avatar file" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <Field label="Username" htmlFor="p-user" error={errs.username}><Input id="p-user" value={f.username} maxLength={20} onChange={set("username")} /></Field>
        <Field label="Bio" htmlFor="p-bio" hint={f.bio.length + "/280"}><Textarea id="p-bio" rows={3} maxLength={280} value={f.bio} onChange={set("bio")} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Website" htmlFor="p-web" error={errs.website}><Input id="p-web" type="url" value={f.website} onChange={set("website")} placeholder="https://" /></Field>
          <Field label="X" htmlFor="p-x" error={errs.twitter}><Input id="p-x" type="url" value={f.twitter} onChange={set("twitter")} placeholder="https://x.com/" /></Field>
          <Field label="Telegram" htmlFor="p-tg" error={errs.telegram}><Input id="p-tg" type="url" value={f.telegram} onChange={set("telegram")} placeholder="https://t.me/" /></Field>
        </div>
        <Field label="Other links" error={errs.social}><SocialLinksEditor value={social} onChange={setSocial} /></Field>
        {!w.session && <p className="text-xs text-muted">Saving asks your wallet to sign a one-time message that proves you own this address. It doesn't cost anything.</p>}
        {error && <Notice tone="down">{error}</Notice>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={invalid || uploading}>{w.session ? "Save" : "Sign and save"}</Button></div>
      </form>
    </Modal>
  );
}
