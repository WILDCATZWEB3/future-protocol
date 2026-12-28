"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAppWallet } from "./WalletProvider";
import { Button, Field, Icon, Modal, Notice, Select, Textarea } from "./ui";

const REASONS = [["scam", "Scam or fraud"], ["impersonation", "Impersonation"], ["spam", "Spam"], ["offensive", "Offensive content"], ["other", "Other"]];

export function ReportButton({ mint, wallet, label = "Report" }: { mint?: string; wallet?: string; label?: string }) {
  const w = useAppWallet();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("scam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await w.withSession((t) => api.report({ ...(mint ? { mint } : { wallet }), reason, ...(details.trim() ? { details: details.trim() } : {}) }, t));
      setDone(true);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { if (!w.address) return w.openPicker(); setDone(false); setError(null); setOpen(true); }}><Icon name="flag" className="size-3.5" />{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={mint ? "Report token" : "Report wallet"}>
        {done ? <div className="space-y-3"><Notice tone="up">Thanks. Your report was sent to the moderators.</Notice><Button onClick={() => setOpen(false)}>Close</Button></div> : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Field label="Reason" htmlFor="report-reason"><Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="Details (optional)" htmlFor="report-details"><Textarea id="report-details" rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
            {!w.session && <p className="text-xs text-muted">You'll sign a message with your wallet to confirm the report is from you. It costs nothing.</p>}
            {error && <Notice tone="down">{error}</Notice>}
            <Button type="submit" variant="primary" loading={busy} className="w-full">Submit report</Button>
          </form>
        )}
      </Modal>
    </>
  );
}
