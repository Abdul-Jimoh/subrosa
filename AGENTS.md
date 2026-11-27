# AGENTS.md

Guidance for coding agents working in this repository. The README explains what Subrosa is; this file covers how to
change it safely.

## Commands

```bash
npm install
npm test            # Vitest, no network; must pass before every commit
npm run typecheck   # tsc --noEmit
npm run eval        # pattern-layer scores on eval/cases and eval/heldout
npm run build       # typecheck + production bundle in dist/
npm run dev         # Vite on :5173; needs .env.local (see .env.example)
```

Node 24.12 or later. Never read or print `.env.local`; `.env.example` lists the variables.

## Layout

- `src/core/`: pure TypeScript, no DOM, no Firebase. Detection merge, placeholders, the final leak check
  (`verify.ts`), request sealing and consent (`request.ts`), the ledger. Every change here needs tests in `test/`.
- `src/ai/`: the only code that calls Firebase AI Logic. `ondevice.ts` (ONLY_ON_DEVICE detection), `cloud.ts`
  (ONLY_IN_CLOUD tasks), `settings.ts` (Remote Config).
- `src/ui/`: React 19 app. `engine.ts` wires the UI to `src/ai`; pages are in `src/ui/pages/`.
- `eval/`: annotated notes and saved results. `eval/heldout/` is the honest test set: never tune against it.

## Invariants (do not break these)

1. **Detection never runs in the cloud.** The on-device model is used only with `InferenceMode.ONLY_ON_DEVICE`, only
   after `LanguageModel.availability()` reports it ready, and a response whose `inferenceSource` is not on-device is
   rejected. Without a local model the app uses the pattern layer and safe mode; it never sends the raw note anywhere.
2. **Only sealed payloads reach the cloud.** `cloud.ts` accepts only a payload produced by `prepareRequest`, which
   throws `RequestBlockedError` if the final check finds a leak, or if safe-mode consent doesn't match the digest of
   the exact text being sent.
3. **The ledger entry is written before the request is sent**, and it never stores real identifier values, the
   placeholder map or the restored answer.
4. **Cloud answers render as plain text.** No `dangerouslySetInnerHTML`, no Markdown or link rendering
   (`src/ui/render.tsx`, covered by `test/render.test.ts`).
5. **The App Check debug token stays dev-only.** It is set only behind `import.meta.env.DEV` in `src/firebase.ts`.

## Data rules

- Test and sample notes use made-up names, numbers and contacts. Never add real patient data, real people's details,
  keys or secrets.
- Clinical text adapted from published case reports keeps its citation and its list of changes at the top of the file.
- Don't change annotations in `eval/heldout/` to improve a score; record misses in `eval/README.md` instead.

## Style

- TypeScript strict mode; keep `src/core` free of UI and network code.
- UI copy is plain, short and honest about limits. Each heading or sentence uses one colour and one font.
- Small, focused commits with messages that say what changed.
