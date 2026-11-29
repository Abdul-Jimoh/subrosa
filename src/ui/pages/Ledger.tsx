import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { LedgerEntry } from "../../core/ledger";
import { Arrow, Chip } from "../components";
import { ledger, ledgerEntries, notifyLedger, onLedgerChange } from "../engine";
import { gsap, reducedMotion } from "../motion";

const TASK: Record<string, string> = {
  summary: "Summary",
  "discharge-letter": "Discharge letter",
  "patient-explanation": "Patient explanation",
  "problem-list": "Problem list",
  question: "Own request",
};

export default function Ledger() {
  const [entries, setEntries] = useState<LedgerEntry[]>(() => ledgerEntries());
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => onLedgerChange(() => setEntries(ledgerEntries())), []);
  useLayoutEffect(() => {
    if (!list.current || reducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.from(".ledger-item", { opacity: 0, y: 18, duration: 0.5, stagger: 0.05, ease: "power2.out" });
    }, list);
    return () => ctx.revert();
  }, []);

  const clear = () => {
    if (!confirm("Clear the ledger on this device? This can't be undone.")) return;
    ledger.clear();
    notifyLedger();
  };
  const sent = entries.filter((e) => e.outcome === "sent").length;
  const blocked = entries.filter((e) => e.outcome === "blocked").length;

  return (
    <div className="wrap">
      <div className="page-head">
        <span className="eyebrow">Stored only in this browser</span>
        <h1 className="h1">What left this device.</h1>
        <p className="lede">
          Every request is written here before it is sent: the exact text, the model, where it ran and when. The real
          details and the restored answers are never stored.
        </p>
      </div>
      {entries.length > 0 && (
        <div className="ledger-tools">
          <span className="muted small">{entries.length} request{entries.length === 1 ? "" : "s"}: {sent} sent, {blocked} blocked</span>
          <button className="btn btn-sm" onClick={clear}>Clear ledger</button>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="empty" style={{ background: "var(--surface)" }}>
          <div className="empty-title">Nothing has left yet.</div>
          <p>Run a task in the workspace and it will appear here.</p>
          <Link to="/app?sample=tamponade" className="btn btn-primary">Try a sample note <Arrow /></Link>
        </div>
      ) : (
        <div className="ledger-list" ref={list}>
          {entries.map((e) => (
            <details className="ledger-item" key={e.id}>
              <summary>
                <span className="ledger-time">{new Date(e.at).toLocaleString()}</span>
                <span className="ledger-task">{TASK[e.task] ?? e.task}</span>
                <span className="ledger-meta">
                  <Outcome e={e} />
                  {e.safeModeConsent && <Chip tone="amber">Safe mode, confirmed</Chip>}
                  {e.sent && <Chip>{e.sent.model}</Chip>}
                </span>
              </summary>
              <div className="ledger-body">
                <dl className="kv">
                  <dt>Checked by</dt>
                  <dd>{CHECKED_BY[e.detection]}</dd>
                  {e.inferenceSource && (<><dt>Ran</dt><dd>{e.inferenceSource === "in_cloud" ? "In the cloud (Firebase AI Logic)" : e.inferenceSource}</dd></>)}
                  {e.durationMs !== undefined && (<><dt>Took</dt><dd>{(e.durationMs / 1000).toFixed(1)} s</dd></>)}
                  {e.sent && (<><dt>Size</dt><dd>{e.sent.chars.toLocaleString()} characters, {e.placeholdersSent.length} placeholders</dd></>)}
                  {e.markedSafe && e.markedSafe.length > 0 && (<><dt>Let through by you</dt><dd>{e.markedSafe.map((m) => `“${m}”`).join(", ")}</dd></>)}
                  {e.reason && (<><dt>{e.outcome === "blocked" ? "Why blocked" : "Error"}</dt><dd>{e.reason}</dd></>)}
                  {e.integrity && e.integrity.invented.length > 0 && (<><dt>Invented placeholders</dt><dd>{e.integrity.invented.join(", ")}</dd></>)}
                </dl>
                {e.sent ? (
                  <>
                    <span className="field-label">Exact text sent</span>
                    <pre className="payload" tabIndex={0}>{`[system]\n${e.sent.systemInstruction}\n\n[user]\n${e.sent.prompt}`}</pre>
                  </>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>Nothing was sent, so nothing is stored.</p>
                )}
                {e.received && (
                  <>
                    <span className="field-label">Answer as it arrived (placeholders, before restoring)</span>
                    <pre className="payload" tabIndex={0}>{e.received}</pre>
                  </>
                )}
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

function Outcome({ e }: { e: LedgerEntry }) {
  switch (e.outcome) {
    case "sent": return <Chip tone="local">Sent</Chip>;
    case "blocked": return <Chip tone="danger">Blocked, nothing sent</Chip>;
    case "failed": return <Chip tone="danger">Failed</Chip>;
    default: return <Chip tone="amber">Sending… (or tab closed)</Chip>;
  }
}

const CHECKED_BY: Record<LedgerEntry["detection"], string> = {
  complete: "Gemini Nano + pattern layer, on this device",
  partial: "Gemini Nano on part of the note, pattern layer on all of it",
  failed: "Pattern layer only: Gemini Nano failed on this note",
  "not-used": "Pattern layer only (safe mode)",
};
