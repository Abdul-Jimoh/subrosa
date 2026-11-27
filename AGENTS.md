# AGENTS.md

A map of this repository for coding agents and reviewers. The README explains what Subrosa is; this file says where
things live, how to run them, and which file, test or command backs each claim in the README.

## Setup and the one command

```bash
npm install
npm run check       # typecheck + all tests + pattern-layer evaluation; no network, no Firebase project needed
```

Expected output of `npm run check`: `tsc` prints nothing, Vitest reports `Test Files 8 passed (8)` and
`Tests 285 passed (285)`, and the evaluation prints `Leaked to the cloud payload: 20/138 identifiers` (dev set) and
`37/84 identifiers` (held-out set), each followed by `same scores as the saved file, not rewritten`.

Other commands:

```bash
npm test            # Vitest only; must pass before every commit
npm run typecheck   # tsc --noEmit
npm run eval        # pattern-layer scores on eval/cases and eval/heldout
npm run build       # typecheck + production bundle in dist/
npm run dev         # Vite on :5173; needs .env.local with a Firebase web config (see .env.example)
```

Node 24.12 or later. Never read or print `.env.local`; `.env.example` lists the variables.

## Layout

- `src/core/`: pure TypeScript, no DOM, no Firebase. Detection merge, placeholders, the final leak check
  (`verify.ts`), request sealing and consent (`request.ts`), the ledger. Every change here needs tests in `test/`.
- `src/ai/`: the only code that calls Firebase AI Logic. `ondevice.ts` (ONLY_ON_DEVICE detection), `cloud.ts`
  (ONLY_IN_CLOUD tasks), `settings.ts` (Remote Config).
- `src/ui/`: React 19 app. `engine.ts` wires the UI to `src/ai`; pages are in `src/ui/pages/`; sample notes in
  `samples.ts`.
- `eval/`: annotated notes (`cases/` is the dev set, `heldout/` the test set) and saved results in `eval/results/`.
- `dev/`: browser harnesses, including `/dev/eval.html` for the on-device evaluation.
- `docs/screenshots/`: images used in the README.

## Demo data

- Hosted app: https://subrosa.site. No account; Anonymous Authentication signs each browser in.
- Sample notes load by URL: `/app?sample=tamponade`, `letter`, `dental`, `neuro` (defined in `src/ui/samples.ts`,
  text from `eval/cases/01`, `08`, `09`, `07`). Each is a published CC BY 4.0 case report with made-up identifiers.
- Safe-mode block demo: tick "Pattern layer only (safe mode)", paste `Patient JaneRoe, ref mrn_00482913.` and click
  Find identifiers. The final check flags `00482913` and Send stays disabled.

## README claims and their evidence

| Claim | Evidence | Expected |
|---|---|---|
| Detection runs only on the device; a cloud-served reply is rejected | `src/ai/ondevice.ts`; `test/ondevice.test.ts` "rejects a reply the SDK reports as served from the cloud" | passes |
| The detector is used only when `LanguageModel.availability()` reports it ready | `test/ondevice.test.ts` "on-device detector gate" | passes |
| Cloud tasks run ONLY_IN_CLOUD and a reply from elsewhere is rejected | `src/ai/cloud.ts`; `test/cloud.test.ts` "rejects an answer that didn't come from the cloud" | passes |
| Only payloads sealed by `prepareRequest` reach the cloud | `test/cloud.test.ts` "refuses a payload that didn't come from prepareRequest"; `test/request.test.ts` "does not treat a look-alike object as sealed" | passes |
| The ledger entry is written before sending | `test/cloud.test.ts` "sends the sealed prompt in cloud-only mode, logged before sending" | passes |
| The ledger never stores real values or the restored answer | `test/request.test.ts` "records the exact payload before sending, then the answer, and never the restored values" | passes |
| Same identifier, same placeholder, in the note and the question | `test/core.test.ts` "gives the same entity the same placeholder"; `test/request.test.ts` "redacts the question with the same map as the note" | passes |
| The final check catches known identifiers in any case or spacing | `src/core/verify.ts`; `test/core.test.ts` "finds every occurrence, case-insensitively and across lines", "matches findings whose whitespace differs" | passes |
| A missed identifier blocks the request | `test/request.test.ts` "blocks when an identifier the detector missed would still be sent"; `test/properties.test.ts` "either blocks or sends a prompt that contains no detected identifier" | passes |
| Every send needs consent to the exact text, even after a full on-device check; changing the task voids it | `test/request.test.ts` "a complete on-device check still needs consent to the exact text", "binds consent to the exact payload the clinician saw", "consent also covers the task label" | passes |
| Answers render as plain text, never HTML or links | `src/ui/render.tsx`; `test/render.test.ts` | passes |
| Held-out, patterns only: 56.0% hidden, 37 of 84 would be sent | `npm run eval`; `eval/results/heldout-patterns-only.json` | `Recall (fully masked): 56.0%`, `37/84` |
| Held-out, Gemini Nano + patterns: 94.0% hidden, 5 of 84 would be sent | `eval/results/heldout-on-device.json` (browser run via `/dev/eval.html`; needs Chrome with Gemini Nano) | `metrics` in the file |
| The hosted page can only connect to Firebase and reCAPTCHA hosts | `firebase.json` (`Content-Security-Policy`) | `curl -sI https://subrosa.site/app` shows the header |
| The App Check debug token is dev-only | `src/firebase.ts`, set only under `import.meta.env.DEV` | after `npm run build`, `grep -rEo '[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}' dist/` prints nothing |

## Invariants (do not break these)

1. **Detection never runs in the cloud.** The on-device model is used only with `InferenceMode.ONLY_ON_DEVICE`, only
   after `LanguageModel.availability()` reports it ready, and a response whose `inferenceSource` is not on-device is
   rejected. Without a local model the app uses the pattern layer and safe mode; it never sends the raw note anywhere.
2. **Only sealed payloads reach the cloud.** `cloud.ts` accepts only a payload produced by `prepareRequest`, which
   throws `RequestBlockedError` if the final check finds a leak, or if the clinician's consent doesn't match the
   digest of the exact text being sent. Consent is required in every mode, including after a full on-device check.
3. **The ledger entry is written before the request is sent**, and it never stores real identifier values, the
   placeholder map or the restored answer.
4. **Cloud answers render as plain text.** No `dangerouslySetInnerHTML`, no Markdown or link rendering
   (`src/ui/render.tsx`, covered by `test/render.test.ts`).
5. **The App Check debug token stays dev-only.** It is set only behind `import.meta.env.DEV` in `src/firebase.ts`.

## Known limits

- The on-device evaluation can't run in Node or headless Chrome; its saved result comes from one machine (Chrome 157,
  8 GB Apple M1).
- Known detector misses (dates with spaces or underscores, names without spaces, a lone surname, some international
  phone formats) are listed in `eval/README.md`.
- The test sets are 22 notes written by one person.
- Live sends need a Firebase project; App Check (reCAPTCHA Enterprise) may refuse automated browsers on the hosted
  site.

## Data rules

- Test and sample notes use made-up names, numbers and contacts. Never add real patient data, real people's details,
  keys or secrets.
- Clinical text adapted from published case reports keeps its citation and its list of changes at the top of the file.
- Don't change annotations in `eval/heldout/` to improve a score; record misses in `eval/README.md` instead.

## Style

- TypeScript strict mode; keep `src/core` free of UI and network code.
- UI copy is plain, short and honest about limits. Each heading or sentence uses one colour and one font.
- Small, focused commits with messages that say what changed.
