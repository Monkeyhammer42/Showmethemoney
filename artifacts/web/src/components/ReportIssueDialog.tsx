import React, { useState } from "react";
import { useReportIssue } from "@/contexts/ReportIssueContext";
import { Loader2, X } from "lucide-react";

export function ReportIssueDialog() {
  const { subject, dialogOpen, closeDialog } = useReportIssue();
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (hp) return;
    setErr(null);
    setSending(true);
    try {
      const st = subject?.subjectType ?? "other";
      const sid = subject?.subjectId ?? null;
      const res = await fetch(`${baseUrl}/api/public/issue-reports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectType: st,
          subjectId: sid,
          pageUrl: typeof window !== "undefined" ? window.location.href : `${baseUrl}/`,
          message: message.trim(),
          contactEmail: email.trim() || null,
          website: hp || null,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || res.statusText);
      }
      setDone(true);
      setMessage("");
      setEmail("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  if (!dialogOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close" onClick={closeDialog} />
      <div className="relative bg-white rounded-xl shadow-xl max-w-lg w-full p-6 border border-border">
        <div className="flex justify-between items-start mb-4">
          <h2 className="text-lg font-semibold text-foreground">Report an issue</h2>
          <button type="button" onClick={closeDialog} className="p-1 rounded hover:bg-slate-100" aria-label="Close dialog">
            <X className="w-5 h-5" />
          </button>
        </div>
        {done ? (
          <p className="text-sm text-emerald-700">Thanks — we have received your report.</p>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Subject: {subject?.subjectType ?? "other"}
              {subject?.subjectId != null ? ` #${subject.subjectId}` : ""}
            </p>
            <label className="block text-sm">
              <span className="font-medium text-foreground">What is wrong?</span>
              <textarea
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
                maxLength={8000}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-foreground">Contact email (optional)</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </label>
            <input type="text" name="website" value={hp} onChange={(e) => setHp(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" />
            {err && <p className="text-sm text-red-600">{err}</p>}
            <div className="flex gap-2 justify-end pt-2">
              <button type="button" onClick={closeDialog} className="px-3 py-2 text-sm rounded-lg border border-border">
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending}
                className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground inline-flex items-center gap-2"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Submit
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
