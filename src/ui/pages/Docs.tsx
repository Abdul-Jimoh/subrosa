import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Arrow } from "../components";
import { scrollToId } from "../motion";

const SECTIONS = [
  ["judges", "For judges"],
  ["what-leaves", "What leaves"],
  ["safe-mode", "Safe mode"],
  ["evaluation", "Evaluation"],
  ["developers", "Developers"],
  ["limits", "Limits"],
  ["about", "About"],
] as const;

export default function Docs() {
  const [active, setActive] = useState<string>(SECTIONS[0][0]);
  useEffect(() => {
    // The last section whose top has passed 30% of the window is the one being read; the first one by default.
    const on = () => {
      const line = window.innerHeight * 0.3;
      let cur: string = SECTIONS[0][0];
      for (const [id] of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) cur = id;
      }
      setActive(cur);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <div className="wrap">
      <div className="page-head">
        <span className="eyebrow">Documentation</span>
        <h1 className="h1">How Subrosa works.</h1>
      </div>
      <div className="docs">
        <nav className="docs-nav" aria-label="On this page">
          <span className="docs-nav-label">On this page</span>
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={active === id ? "true" : undefined} onClick={(e) => { e.preventDefault(); history.replaceState(null, "", `#${id}`); scrollToId(id); }}>
              {label}
            </a>
          ))}
        </nav>
        <article>
          <section id="judges">
          <h2>For judges: two minutes</h2>
          <p className="intro">No account, no install. Everything below works on the hosted app.</p>
          <ol className="judge-steps">
            <li>Open the <Link to="/app?sample=tamponade">workspace with a sample note</Link>. The samples are clinical text from open-access case reports with made-up patient names and record numbers.</li>
            <li>Click <strong>Find identifiers</strong>. In desktop Chrome with the on-device model, Gemini Nano runs locally; elsewhere you'll see safe mode (that's intended, see below).</li>
            <li>Click a highlight to send it as written, or select any text to hide it. The right-hand side updates live with exactly what would be sent.</li>
            <li>Pick a task and <strong>Send to Gemini</strong>. The answer comes back with the real details restored on your screen, marked in green.</li>
            <li>Open the <Link to="/ledger">ledger</Link>: the exact text that left, the model, the time. Try the “Pattern layer only” switch to see the safe-mode consent step.</li>
          </ol>
          <div className="callout">
            <h3>Which browser?</h3>
            <p>Desktop Chrome 148 or later can run Gemini Nano in a web page if the computer passes Chrome's check: about 22 GB free disk, and either a GPU with more than 4 GB of memory or 16 GB RAM with 4 cores (an 8 GB Apple M1 passed in our tests). If Chrome offers a download, the workspace has a button for it (about 4 GB, once). Guest and incognito windows don't get Gemini Nano. Any other browser gets safe mode, which still works end to end.</p>
          </div>

          </section>

          <section id="what-leaves">
          <h2>What leaves this device</h2>
          <p>Only the redacted note and your task go to Gemini, through Firebase AI Logic with App Check. Each identifier is replaced by a typed placeholder such as <code>[NAME_1]</code> or <code>[DATE_2]</code>; the same person always gets the same placeholder, so the cloud model can still reason about who did what.</p>
          <ul>
            <li><strong>Stays here:</strong> the note, the identifiers that were found, the placeholder map, the restored answer, the ledger.</li>
            <li><strong>Sent:</strong> the redacted prompt and fixed instructions telling Gemini to keep placeholders intact. You can read it before sending and in the ledger after.</li>
            <li><strong>Blocked:</strong> anything the last check recognises: an identifier found elsewhere in the note, in any case or spacing, or anything the patterns match, such as a record number written with an underscore. You choose to hide it or let it through.</li>
            <li><strong>Not caught by any check:</strong> an identifier detection missed altogether. That's why, in every mode, nothing is sent until you've read the exact text and confirmed it.</li>
          </ul>
          <p>Detection runs in <code>ONLY_ON_DEVICE</code> mode and is gated on Chrome itself reporting the model available, because the SDK would otherwise fall back to the cloud. Tasks run in <code>ONLY_IN_CLOUD</code> mode, and the app checks where each answer really ran.</p>

          </section>

          <section id="safe-mode">
          <h2>Safe mode</h2>
          <p>Most hybrid apps fall back to the cloud when the device can't cope. For patient notes that fallback would be a breach, so Subrosa treats "no local model" as a normal case: the pattern layer alone checks the note, you see the before-and-after text, and nothing is sent until you confirm that exact text. Change anything and the confirmation no longer counts.</p>

          </section>

          <section id="evaluation">
          <h2>Evaluation</h2>
          <p>Two sets of clinical notes adapted from CC BY 4.0 case reports in PubMed Central, with every identifier annotated by hand. Names and numbers are made up; a few notes keep a date, age or place from the published case, and each note says which. The detector was tuned on the first set; the second was written afterwards and committed before the tuned detector ever ran on it.</p>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Run</th><th>Identifiers hidden</th><th>Would have been sent</th><th>Precision</th></tr></thead>
              <tbody>
                <tr><td><strong>Held-out, on-device</strong></td><td><strong>94.0%</strong></td><td><strong>5 of 84</strong></td><td>88.0%</td></tr>
                <tr><td>Held-out, pattern layer only</td><td>56.0%</td><td>37 of 84</td><td>100%</td></tr>
                <tr><td>Tuned set, on-device</td><td>99.3%</td><td>1 of 138</td><td>96.5%</td></tr>
                <tr><td>Tuned set, before tuning</td><td>93.5%</td><td>9 of 138</td><td>81.5%</td></tr>
              </tbody>
            </table>
          </div>
          <p>On-device runs: Chrome 157, 8 GB Apple M1, median 7.9 s per note. The held-out row is the honest estimate. The full method, every miss and every change made after each run are in <code>eval/README.md</code> in the repository.</p>

          </section>

          <section id="developers">
          <h2>Developers</h2>
          <h3>Run it locally</h3>
          <pre><code>{`npm ci
cp .env.example .env.local   # Firebase web config + App Check debug token
npm run dev                  # http://localhost:5173
npm test                     # unit and property tests
npm run eval                 # pattern-layer evaluation on both sets`}</code></pre>
          <p>On localhost App Check uses its debug provider: leave <code>VITE_APPCHECK_DEBUG_TOKEN</code> empty on first run, register the token the SDK prints in the browser console, then put it in <code>.env.local</code>. The on-device evaluation runs at <code>/dev/eval.html</code> on the dev server.</p>
          <h3>Where things are</h3>
          <ul>
            <li><code>src/core</code>: detection, placeholders, the leak check, consent and the ledger. Pure TypeScript with no network access.</li>
            <li><code>src/ai</code>: the two Firebase AI Logic adapters (on-device detection, cloud tasks) and Remote Config settings.</li>
            <li><code>src/ui</code>: this interface (React, GSAP, Lenis).</li>
            <li><code>eval</code>: the test notes, results and runners.</li>
          </ul>

          </section>

          <section id="limits">
          <h2>Limits</h2>
          <ul>
            <li>Detection isn't perfect: on unseen notes about 1 identifier in 17 slipped through. Read the preview, especially in safe mode.</li>
            <li>Some formats are known misses: dates written with spaces or underscores, names written without spaces, some international phone numbers.</li>
            <li>The test notes are 22 notes written by one person; treat per-type numbers as indicative.</li>
            <li>This is a hackathon prototype, not a certified medical device or a HIPAA compliance tool.</li>
          </ul>

          </section>

          <section id="about">
          <h2>About</h2>
          <p>The name comes from the Latin "sub rosa", under the rose, the old sign that what is said stays confidential. Built for #BuildHybridAI 2026 with Chrome's built-in Gemini Nano and Firebase AI Logic. Licensed under Apache-2.0. Sample notes use made-up patient names and record numbers; each one credits its source article and lists what was changed.</p>
          <p style={{ marginTop: 28 }}><Link to="/app?sample=tamponade" className="btn btn-primary">Open the workspace <Arrow /></Link></p>
          </section>
        </article>
      </div>
    </div>
  );
}
