import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router";
import type { CloudResult } from "../../ai/cloud";
import type { CloudSettings } from "../../ai/settings";
import type { Detection } from "../../core/detector";
import { mergeSpans } from "../../core/merge";
import { addManualSpans, guessManualType, previewRequest, RequestBlockedError, TASKS, type PrepareInput, type Preview, type Task } from "../../core/request";
import type { PhiType, Span } from "../../core/types";
import { Arrow, Chip } from "../components";
import {
  detectText, deviceAvailability, deviceReady, firebase, ledgerEntries, onLedgerChange, prepareDevice, send, settings,
  type DeviceAvailability,
} from "../engine";
import { gsap, reducedMotion } from "../motion";
import { renderAnswer } from "../render";
import { SAMPLES } from "../samples";

const TASK_LABEL: Record<Task, string> = {
  summary: "Summary",
  "discharge-letter": "Discharge letter",
  "patient-explanation": "Explain to the patient",
  "problem-list": "Problem list",
  question: "Your own request",
};
const TYPE_LABEL: Partial<Record<PhiType, string>> = {
  NAME: "Name", DATE: "Date", AGE: "Age over 89", LOCATION: "Place", PHONE: "Phone", FAX: "Fax", EMAIL: "Email", URL: "Web address",
  IP: "IP address", SSN: "SSN", MRN: "Record number", HEALTH_PLAN: "Health plan", ACCOUNT: "Account", LICENSE: "Licence",
  VEHICLE: "Vehicle", DEVICE: "Device", ID: "ID number",
};
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

type Avail = DeviceAvailability | "checking";
interface Pop { x: number; y: number; kind: "span"; span: Span; text: string }
interface SelPop { x: number; y: number; kind: "selection"; text: string }

export default function Workspace() {
  const [params, setParams] = useSearchParams();
  const initial = SAMPLES.find((s) => s.id === params.get("sample"));
  const [sampleId, setSampleId] = useState(initial?.id ?? "");
  const [note, setNote] = useState(initial?.text ?? "");
  const sample = SAMPLES.find((s) => s.id === sampleId && s.text === note);

  const fb = useMemo(() => firebase(), []);
  const [avail, setAvail] = useState<Avail>("checking");
  const [forceSafe, setForceSafe] = useState(false);
  const [devProgress, setDevProgress] = useState<number | null>(null);
  const [devError, setDevError] = useState<string>();
  const [cloud, setCloud] = useState<CloudSettings>();

  const [mode, setMode] = useState<"edit" | "review">("edit");
  const [detecting, setDetecting] = useState<{ done: number; total: number } | null>(null);
  const [detection, setDetection] = useState<{ text: string; d: Detection } | null>(null);
  const [hides, setHides] = useState<string[]>([]);
  const [kept, setKept] = useState<string[]>([]);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  // The note box grows with the note, so the page is the only thing that scrolls (no box inside a box).
  useLayoutEffect(() => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [note, mode]);
  const [pop, setPop] = useState<Pop | SelPop | null>(null);

  const [task, setTask] = useState<Task>("summary");
  const [question, setQuestion] = useState("");
  const [qDetection, setQDetection] = useState<{ text: string; d: Detection } | null>(null);
  const [checkingQ, setCheckingQ] = useState(false);
  const [view, setView] = useState<"diff" | "exact">("diff");
  // The digest of the exact text the clinician confirmed. Consent counts only while that same text is on screen.
  const [consentFor, setConsentFor] = useState<string | null>(null);
  const [hideDraft, setHideDraft] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ r: CloudResult; for: string } | null>(null);
  const [error, setError] = useState<string>();
  const [ledgerCount, setLedgerCount] = useState(() => ledgerEntries().length);
  const [tab, setTab] = useState<"local" | "cloud">("local");

  const noteView = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);

  useEffect(() => onLedgerChange(() => setLedgerCount(ledgerEntries().length)), []);
  useEffect(() => {
    // Some browsers expose the API but never answer: after 8 s, treat it as unavailable (safe mode).
    const timeout = new Promise<DeviceAvailability>((r) => setTimeout(() => r("unavailable"), 8000));
    void Promise.race([deviceAvailability(), timeout]).then(setAvail);
    if (!fb.error) void settings().then(setCloud);
  }, [fb.error]);

  const useModel = avail === "available" && !forceSafe && !fb.error;
  const safeMode = !useModel;

  // ---------- note side ----------
  const pickSample = (id: string) => {
    const s = SAMPLES.find((x) => x.id === id);
    setSampleId(id);
    setNote(s?.text ?? "");
    setParams(id ? { sample: id } : {}, { replace: true });
    resetDetection();
  };
  const resetDetection = () => {
    setDetection(null);
    setHides([]);
    setKept([]);
    setMode("edit");
    setResult(null);
    setError(undefined);
    setPop(null);
  };

  const runDetect = async () => {
    if (!note.trim()) return;
    setError(undefined);
    setResult(null);
    setPop(null);
    // Nothing changed since the last run (Edit note, then straight back): reuse it, with your hides, instead of
    // spending another 5-25 s on the on-device model.
    if (detection && detection.text === note && (detection.d.modelStatus !== "not-used") === (useModel && deviceReady())) {
      setMode("review");
      return;
    }
    try {
      if (useModel && !deviceReady()) {
        setDevProgress(0);
        await prepareDevice((f) => setDevProgress(f));
        setDevProgress(null);
      }
    } catch (e) {
      setDevError(e instanceof Error ? e.message : String(e));
      setDevProgress(null);
    }
    setDetecting({ done: 0, total: 0 });
    try {
      const d = await detectText(note, { useModel: useModel && deviceReady(), onProgress: (done, total) => setDetecting({ done, total }) });
      setDetection({ text: note, d });
      // Keep what you hid or let through, where it still appears in the edited note.
      const inNote = (t: string) => note.toLowerCase().includes(t.toLowerCase());
      setHides((h) => h.filter(inNote));
      setKept((k) => k.filter(inNote));
      setMode("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDetecting(null);
    }
  };

  const downloadModel = async () => {
    setDevError(undefined);
    try {
      setDevProgress(0);
      await prepareDevice((f) => setDevProgress(f));
      setAvail(await deviceAvailability());
    } catch (e) {
      setDevError(e instanceof Error ? e.message : String(e));
    } finally {
      setDevProgress(null);
    }
  };

  const spans = useMemo(() => {
    if (!detection || detection.text !== note) return [];
    const keptSet = new Set(kept.map(norm));
    let out = detection.d.spans.filter((s) => !keptSet.has(norm(note.slice(s.start, s.end))));
    for (const h of hides) out = addManualSpans(note, out, h, guessManualType(h));
    return mergeSpans(out);
  }, [detection, note, hides, kept]);

  const onNoteMouseUp = () => {
    const sel = window.getSelection();
    const box = noteView.current;
    if (!sel || sel.isCollapsed || !box || !box.contains(sel.anchorNode)) return;
    const text = sel.toString().trim();
    if (text.length < 2 || text.length > 80) return;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    const b = box.getBoundingClientRect();
    setPop({ kind: "selection", text, x: r.left - b.left + r.width / 2, y: r.top - b.top });
  };
  const onMarkClick = (e: RMouseEvent<HTMLElement> | RKeyboardEvent<HTMLElement>, span: Span) => {
    e.stopPropagation();
    opener.current = e.currentTarget;
    const r = e.currentTarget.getBoundingClientRect();
    const b = noteView.current!.getBoundingClientRect();
    setPop({ kind: "span", span, text: note.slice(span.start, span.end), x: r.left - b.left + r.width / 2, y: r.top - b.top });
  };
  const hide = (text: string) => {
    setHides((h) => (h.some((x) => norm(x) === norm(text)) ? h : [...h, text]));
    setKept((k) => k.filter((x) => norm(x) !== norm(text)));
    setPop(null);
    window.getSelection()?.removeAllRanges();
  };
  const keep = (text: string) => {
    setKept((k) => (k.some((x) => norm(x) === norm(text)) ? k : [...k, text]));
    setHides((h) => h.filter((x) => norm(x) !== norm(text)));
    setPop(null);
  };

  // ---------- question detection (on this device, debounced) ----------
  useEffect(() => {
    if (task !== "question" || !question.trim() || mode !== "review") return;
    if (qDetection?.text === question) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setCheckingQ(true);
      try {
        const d = await detectText(question, { useModel: useModel && deviceReady(), signal: ctl.signal });
        if (!ctl.signal.aborted) setQDetection({ text: question, d });
      } catch {
        /* aborted or failed: the preview waits */
      } finally {
        if (!ctl.signal.aborted) setCheckingQ(false);
      }
    }, 700);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [task, question, mode, useModel, qDetection?.text]);

  // ---------- the request, previewed live ----------
  const input: PrepareInput | null = useMemo(() => {
    if (mode !== "review" || !detection || detection.text !== note || !cloud) return null;
    const isQ = task === "question";
    if (isQ && (!question.trim() || qDetection?.text !== question)) return null;
    let qSpans = isQ ? qDetection!.d.spans : undefined;
    if (qSpans) for (const h of hides) qSpans = addManualSpans(question, qSpans, h, guessManualType(h));
    const status = isQ && qDetection!.d.modelStatus !== "complete" ? qDetection!.d.modelStatus : detection.d.modelStatus;
    return {
      task, note, noteSpans: spans, question: isQ ? question : undefined, questionSpans: qSpans, detection: status,
      markedSafe: kept, instruction: cloud.instructions[task],
    };
  }, [mode, detection, note, cloud, task, question, qDetection, spans, hides, kept]);

  const preview: Preview | null = useMemo(() => {
    if (!input) return null;
    try {
      return previewRequest(input);
    } catch {
      return null;
    }
  }, [input]);
  const consent = !!preview && consentFor === preview.digest;

  const canSend = !!preview && preview.leaks.length === 0 && consent && !sending;

  const doSend = async () => {
    if (!input || !preview || !cloud) return;
    setSending(true);
    setError(undefined);
    try {
      const r = await send({ ...input, consentDigest: consentFor ?? undefined }, cloud);
      setResult({ r, for: preview.digest });
    } catch (e) {
      setError(e instanceof RequestBlockedError ? e.message : `The request failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSending(false);
    }
  };

  useLayoutEffect(() => {
    if (!result || !answerRef.current || reducedMotion()) return;
    const marks = answerRef.current.querySelectorAll("mark");
    gsap.fromTo(answerRef.current, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.6, ease: "power3.out" });
    gsap.fromTo(marks, { backgroundColor: "rgba(0,0,0,0)" }, { backgroundColor: "", duration: 0.6, stagger: 0.04, delay: 0.3, clearProps: "backgroundColor" });
  }, [result]);

  const copyAnswer = useCallback(() => {
    if (result) void navigator.clipboard?.writeText(result.r.rehydration.text);
  }, [result]);

  // ---------- render ----------
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of spans) m.set(s.type, (m.get(s.type) ?? 0) + 1);
    return m;
  }, [spans]);

  return (
    <div className="ws" onClick={() => setPop(null)}>
      <div className="ws-bar">
        <label className="visually-hidden" htmlFor="sample">Sample note</label>
        <select id="sample" className="select" value={sampleId} onChange={(e) => pickSample(e.target.value)}>
          <option value="">Paste your own note</option>
          {SAMPLES.map((s) => (
            <option key={s.id} value={s.id}>Sample: {s.label} ({s.kind})</option>
          ))}
        </select>
        <label className="switch">
          <input type="checkbox" checked={forceSafe} onChange={(e) => { setForceSafe(e.target.checked); resetDetection(); }} />
          Pattern layer only (safe mode)
        </label>
        <span className="grow" />
        <Link to="/ledger" className="btn btn-sm">Ledger · {ledgerCount}</Link>
      </div>

      {fb.error && (
        <div className="status status-danger config-error" role="alert">
          <div className="grow"><strong>Firebase isn't configured</strong>{fb.error}. Detection still works in safe mode; sending needs the config (see Docs → Developers).</div>
        </div>
      )}

      <div className="ws-tabs" role="tablist" aria-label="Sides">
        <button role="tab" id="tab-local" aria-controls="pane-local" aria-selected={tab === "local"} onClick={() => setTab("local")}>
          This device {mode === "review" && <span className="count" aria-label={`${spans.length} hidden`}>{spans.length}</span>}
        </button>
        <button role="tab" id="tab-cloud" aria-controls="pane-cloud" aria-selected={tab === "cloud"} onClick={() => setTab("cloud")}>
          Cloud {result ? <span className="count">✓</span> : null}
        </button>
      </div>

      <div className="ws-grid" data-tab={tab}>
        {/* ---------------- This device ---------------- */}
        <section className="ws-pane ws-local" id="pane-local" role="tabpanel" aria-labelledby="tab-local">
          <div className="pane-head">
            <span id="local-title" className="pane-title">This device</span>
            <Chip tone="local">Nothing here is sent</Chip>
          </div>
          <div className="pane-body">
            <DeviceStatus avail={avail} forced={forceSafe} progress={devProgress} error={devError} onDownload={downloadModel} />

            {mode === "edit" ? (
              <>
                <div>
                  <label className="field-label" htmlFor="note">Clinical note</label>
                  <textarea
                    id="note" ref={noteRef} className="note-input" value={note} spellCheck={false}
                    placeholder="Paste a note, or pick a sample above. Don't paste real patient data into a demo you don't control."
                    onChange={(e) => { setNote(e.target.value); if (detection) setDetection(null); }}
                  />
                </div>
                {sample && <SampleCredit sample={sample} />}
                <div className="row">
                  <button className="btn btn-primary" onClick={runDetect} disabled={!note.trim() || !!detecting || devProgress !== null}>
                    {detecting ? "Detecting…" : "Find identifiers"} {!detecting && <Arrow />}
                  </button>
                  <span className="muted" style={{ fontSize: 14 }}>
                    {useModel ? "Gemini Nano + patterns, on this device." : "Pattern layer, on this device."}
                  </span>
                </div>
                {detecting && (
                  <div aria-live="polite">
                    <div className="progress"><i style={{ width: `${detecting.total ? (100 * detecting.done) / detecting.total : 8}%` }} /></div>
                    <p className="muted" style={{ fontSize: 13.5, margin: "8px 0 0" }}>
                      {detecting.total ? `Part ${Math.min(detecting.done + 1, detecting.total)} of ${detecting.total}. ` : ""}
                      On an 8 GB laptop this takes 5 to 25 seconds per note.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="row-between">
                  <div>
                    <strong style={{ fontSize: 17 }}>{spans.length} identifier{spans.length === 1 ? "" : "s"} hidden</strong>
                    <p className="muted small">Tap or press Enter on a highlight to send it as written. Select any text to hide it.</p>
                  </div>
                  <button className="btn btn-sm" onClick={() => setMode("edit")}>Edit note</button>
                </div>
                <div className="note-view" ref={noteView} onMouseUp={onNoteMouseUp} onTouchEnd={() => setTimeout(onNoteMouseUp, 350)} onClick={(e) => e.stopPropagation()}>
                  {renderNote(note, spans, onMarkClick)}
                  {pop && (
                    <div className="popover" style={{ left: clampX(pop.x, noteView.current), top: Math.max(0, pop.y - 48) }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") { setPop(null); opener.current?.focus(); } }}>
                      {pop.kind === "selection" ? (
                        <button autoFocus onClick={() => hide(pop.text)}>Hide “{short(pop.text)}”</button>
                      ) : pop.span.sources.includes("manual") ? (
                        <button onClick={() => { setHides((h) => h.filter((x) => norm(x) !== norm(pop.text))); setPop(null); }}>Stop hiding</button>
                      ) : (
                        <>
                          <span className="label">{TYPE_LABEL[pop.span.type] ?? pop.span.type}</span>
                          <button onClick={() => keep(pop.text)}>Not an identifier: send as written</button>
                        </>
                      )}
                      {/* Focus lands on Close unless the action hides more: pressing Enter must never un-hide anything. */}
                      <button autoFocus={pop.kind !== "selection"} onClick={() => { setPop(null); opener.current?.focus(); }} aria-label="Close">✕</button>
                    </div>
                  )}
                </div>
                <form
                  className="hide-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const t = hideDraft.trim();
                    if (t.length >= 2 && note.toLowerCase().includes(t.toLowerCase())) { hide(t); setHideDraft(""); }
                  }}
                >
                  <label className="visually-hidden" htmlFor="hide-text">Text to hide</label>
                  <input id="hide-text" className="text-input" value={hideDraft} onChange={(e) => setHideDraft(e.target.value)} placeholder="Type something it missed, to hide it" />
                  <button className="btn btn-sm" type="submit" disabled={hideDraft.trim().length < 2 || !note.toLowerCase().includes(hideDraft.trim().toLowerCase())}>Hide</button>
                </form>
                <div className="legend" aria-label="Legend">
                  {[...counts].map(([t, n]) => (
                    <span key={t}><i className={`tok-${t}`} />{TYPE_LABEL[t as PhiType] ?? t} · {n}</span>
                  ))}
                </div>
                {kept.length > 0 && (
                  <p className="muted" style={{ fontSize: 14, margin: 0 }}>
                    Sent as written by your choice: {kept.map((k) => `“${k}”`).join(", ")}.{" "}
                    <button className="btn btn-sm btn-ghost" onClick={() => setKept([])}>Undo</button>
                  </p>
                )}
                {sample && <SampleCredit sample={sample} />}
                <button className="btn btn-dark mobile-only" onClick={() => { setTab("cloud"); window.scrollTo(0, 0); }}>
                  Next: choose a task <Arrow />
                </button>
              </>
            )}
          </div>
        </section>

        {/* ---------------- Cloud ---------------- */}
        <section className="ws-pane ws-cloud" id="pane-cloud" role="tabpanel" aria-labelledby="tab-cloud">
          <div className="pane-head">
            <span id="cloud-title" className="pane-title">Cloud</span>
            <Chip tone="cloud">{cloud ? cloud.model : "Gemini"}</Chip>
          </div>
          <div className="pane-body">
            <div>
              <span className="field-label">What should Gemini do for you?</span>
              <div className="tasks" role="group" aria-label="Task">
                {TASKS.map((t) => (
                  <button key={t} className="task-pill" aria-pressed={task === t} onClick={() => setTask(t)}>{TASK_LABEL[t]}</button>
                ))}
              </div>
            </div>
            {task === "question" && (
              <div>
                <label className="field-label" htmlFor="q">Your request (checked on this device too)</label>
                <input id="q" className="text-input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. Write a referral to cardiology, or: what follow-up does she need?" />
                {checkingQ && <p className="muted" style={{ fontSize: 13.5, margin: "6px 0 0" }}>Checking your request for identifiers…</p>}
              </div>
            )}

            {mode !== "review" ? (
              <div className="empty">
                <div className="empty-title">Nothing has left this device.</div>
                <p>Find the identifiers first. You'll see exactly what would be sent before anything goes.</p>
                <button className="btn btn-sm mobile-only" onClick={() => setTab("local")}>Go to the note</button>
              </div>
            ) : !preview ? (
              <div className="empty"><div className="empty-title">Almost ready</div><p>{task === "question" ? "Type your request above." : "Loading settings…"}</p></div>
            ) : (
              <>
                {preview.leaks.length > 0 ? (
                  <div className="status status-danger" role="alert">
                    <div className="grow">
                      <strong>Blocked: {uniqueLeaks(preview.leaks).length} thing{uniqueLeaks(preview.leaks).length === 1 ? "" : "s"} still look like identifiers</strong>
                      The last check before sending found these. Hide them, or confirm they identify no one.
                      <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
                        {uniqueLeaks(preview.leaks).map((t) => (
                          <div key={t} className="leak-row">
                            <code>{t}</code>
                            <button className="btn btn-sm btn-dark" onClick={() => hide(t)}>Hide it</button>
                            <button className="btn btn-sm" onClick={() => keep(t)}>Not an identifier</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : preview.safeMode ? (
                  <div className="status status-amber" role="status">
                    <div className="grow">
                      <strong>Safe mode: check this before it goes</strong>
                      {safeMode
                        ? "Without Chrome's on-device model, only the pattern layer checked this note. It misses some names and places."
                        : input?.detection === "failed" || input?.detection === "not-used"
                          ? "The on-device model didn't run on this note, so only the pattern layer checked it."
                          : "The on-device model couldn't check all of this note, so parts were checked by the pattern layer only."}{" "}
                      Read the text below. Nothing is sent until you confirm.
                    </div>
                  </div>
                ) : (
                  <div className="status status-local" role="status">
                    <div className="grow">
                      <strong>Checked on this device</strong>
                      {"Gemini Nano and the pattern layer checked the whole note. "}
                      {preview.markedSafe.length > 0
                        ? `${preview.markedSafe.length === 1 ? "One item you marked" : `${preview.markedSafe.length} items you marked`} as not an identifier will be sent as written. `
                        : ""}
                      They still miss some identifiers, about 1 in 17 in our tests, so read the text below before you send it.
                    </div>
                  </div>
                )}

                <div>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <span className="field-label" style={{ margin: 0 }}>What would be sent</span>
                    <div className="seg">
                      <button aria-pressed={view === "diff"} onClick={() => setView("diff")}>Before and after</button>
                      <button aria-pressed={view === "exact"} onClick={() => setView("exact")}>Exact text</button>
                    </div>
                  </div>
                  <div className="payload" tabIndex={0} aria-label="What would be sent">
                    {view === "exact"
                      ? `[system]\n${preview.systemInstruction}\n\n[user]\n${preview.prompt}`
                      : preview.noteSegments.map((g, i) =>
                          g.placeholder ? (
                            <span key={i}><del>{g.text}</del> <span className="ph">{g.placeholder}</span></span>
                          ) : (
                            <span key={i}>{g.text}</span>
                          ),
                        )}
                  </div>
                </div>

                <div className="send-bar">
                {preview.leaks.length === 0 && (view === "exact" ? (
                  <label className="consent">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsentFor(e.target.checked ? preview.digest : null)} />
                    <span>I've read it. Send exactly this text to Gemini.</span>
                  </label>
                ) : (
                  <div className="consent consent-pending">
                    <span>Before and after shows the note only. To confirm, read the exact text, with the instructions and your request.</span>
                    <button className="btn btn-sm" onClick={() => setView("exact")}>Read the exact text</button>
                  </div>
                ))}
                <div className="row">
                  <button className="btn btn-dark" disabled={!canSend} onClick={doSend}>
                    {sending ? "Waiting for Gemini…" : `Send to Gemini`} {!sending && <Arrow />}
                  </button>
                  <span className="muted" style={{ fontSize: 13.5 }}>Logged in the ledger before it leaves.</span>
                </div>
                </div>
              </>
            )}

            {error && <div className="status status-danger" role="alert"><div className="grow"><strong>Not sent</strong>{error}</div></div>}

            {result && (
              <div ref={answerRef} style={{ display: "grid", gap: 12 }}>
                <div className="row-between">
                  <span className="field-label" style={{ margin: 0 }}>
                    Answer, restored on this device ({(result.r.durationMs / 1000).toFixed(1)} s)
                  </span>
                  <button className="btn btn-sm" onClick={copyAnswer}>Copy</button>
                </div>
                <div className="answer">{renderAnswer(result.r.rehydration.text, result.r.rehydration.restored)}</div>
                <IntegrityNote r={result.r} stale={result.for !== preview?.digest} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function DeviceStatus(props: { avail: Avail; forced: boolean; progress: number | null; error?: string; onDownload: () => void }) {
  const { avail, forced, progress, error, onDownload } = props;
  if (progress !== null)
    return (
      <div className="status" aria-live="polite">
        <div className="grow">
          <strong>Starting Gemini Nano on this device</strong>
          <div className="progress" style={{ marginTop: 8 }}><i style={{ width: `${Math.max(4, progress * 100)}%` }} /></div>
        </div>
      </div>
    );
  if (error)
    return <div className="status status-amber"><div className="grow"><strong>Couldn't start the on-device model</strong>{error} Detection falls back to the pattern layer, and sending will ask you first.</div></div>;
  if (forced)
    return <div className="status status-amber"><div className="grow"><strong>Safe mode, by your choice</strong>Only the pattern layer runs. You'll check the text before anything is sent.</div></div>;
  switch (avail) {
    case "checking":
      return <div className="status"><div className="grow"><strong>Checking this browser…</strong>Looking for Chrome's built-in model.</div></div>;
    case "available":
      return <div className="status status-local"><div className="grow"><strong>Gemini Nano is on this device</strong>Detection runs locally. It never falls back to the cloud.</div></div>;
    case "downloadable":
    case "downloading":
      return (
        <div className="status status-amber">
          <div className="grow"><strong>Chrome can add its on-device model</strong>A one-time download of about 4 GB, then everything runs locally. Until then, safe mode works.</div>
          <button className="btn btn-sm btn-dark" onClick={onDownload}>Download</button>
        </div>
      );
    default:
      return (
        <div className="status status-amber">
          <div className="grow">
            <strong>Safe mode: no on-device model in this browser</strong>
            The pattern layer still runs here and nothing leaves without your OK. For full detection, use desktop Chrome (see <Link to="/docs#judges">Docs</Link>).
          </div>
        </div>
      );
  }
}

function SampleCredit({ sample }: { sample: (typeof SAMPLES)[number] }) {
  return (
    <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
      Sample note: clinical text adapted from {sample.source.replace(/^PMC\d+ · /, "")} (CC BY 4.0). Changes: {sample.changes}.
    </p>
  );
}

function IntegrityNote({ r, stale }: { r: CloudResult; stale: boolean }) {
  const { integrity: g, rehydration } = r;
  return (
    <div className="muted" style={{ fontSize: 13.5, display: "grid", gap: 4 }}>
      <span>
        {rehydration.restored.length} detail{rehydration.restored.length === 1 ? "" : "s"} restored (marked in green).{" "}
        {g.missing.length > 0 && `${g.missing.length} placeholder${g.missing.length === 1 ? " wasn't" : "s weren't"} used, which is normal for a summary. `}
        {g.altered.length > 0 && `${g.altered.length} came back slightly reworded and were restored anyway. `}
      </span>
      {g.invented.length > 0 && (
        <span style={{ color: "var(--danger)" }}>
          Gemini wrote placeholders that were never sent ({g.invented.join(", ")}). They're left as written: check that part.
        </span>
      )}
      {stale && <span>You've changed the note or task since this answer.</span>}
    </div>
  );
}

function renderNote(note: string, spans: Span[], onClick: (e: RMouseEvent<HTMLElement> | RKeyboardEvent<HTMLElement>, s: Span) => void) {
  const out: React.ReactNode[] = [];
  let cursor = 0;
  spans.forEach((s, i) => {
    if (s.start > cursor) out.push(note.slice(cursor, s.start));
    out.push(
      <mark key={i} className={`tok tok-${s.type}`} data-manual={s.sources.includes("manual")} title={TYPE_LABEL[s.type] ?? s.type}
        tabIndex={0} role="button" aria-label={`${TYPE_LABEL[s.type] ?? s.type}: ${note.slice(s.start, s.end)}`}
        onClick={(e) => onClick(e, s)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(e, s); } }}>
        {note.slice(s.start, s.end)}
      </mark>,
    );
    cursor = s.end;
  });
  out.push(note.slice(cursor));
  return out;
}

const uniqueLeaks = (leaks: Preview["leaks"]) => Array.from(new Set(leaks.map((l) => l.text.trim()))).filter(Boolean);
const short = (t: string) => (t.length > 28 ? `${t.slice(0, 26)}…` : t);
function clampX(x: number, box: HTMLElement | null): number {
  const w = box?.clientWidth ?? 600;
  return Math.min(Math.max(8, x - 120), Math.max(8, w - 300));
}
