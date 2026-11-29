# Subrosa

**Send the note, not the patient's identity.** Subrosa lets clinicians use Gemini on patient notes. Names, dates
and record numbers are found and replaced on their own device, the clinician reads exactly what will be sent, and
the real details are put back only on their screen.

**Try it: [subrosa.site/app?sample=tamponade](https://subrosa.site/app?sample=tamponade)**. No sign-up; a sample
note is already loaded. **Demo video (2 min): [youtu.be/FzKNYS0hO_k](https://youtu.be/FzKNYS0hO_k)**.
Built for #BuildHybridAI 2026 · Apache-2.0

![The workspace: identifiers found in the note on the left; on the right, the same note as Gemini would receive it, with placeholders](docs/screenshots/workspace.png)

| Gemini's answer, restored on the device | The ledger: exactly what left the device |
|---|---|
| ![The answer with the patient's details put back, underlined in green](docs/screenshots/answer.png) | ![A ledger entry showing the exact text sent, the model and where it ran](docs/screenshots/ledger.png) |

Desktop Chrome with Gemini Nano on an 8 GB Apple M1, using the `tamponade` sample.

## Try it in two minutes (judges)

1. Open **[subrosa.site/app?sample=tamponade](https://subrosa.site/app?sample=tamponade)**. Desktop Chrome 148 or
   later in a normal window gives the full hybrid flow (Chrome doesn't offer Gemini Nano to guest or incognito
   windows); any other browser gets safe mode, which also works end to end.
2. Click **Find identifiers**. Gemini Nano and the pattern layer mark the names, dates, record number, places and
   phone numbers on your device.
3. Look at the right-hand side: **Before and after** shows each identifier and its placeholder; **Exact text** shows
   word for word what Gemini will receive.
4. Pick a task (for example **Explain to the patient**), click **Read the exact text**, tick **I've read it**, and
   click **Send to Gemini**. The answer comes back with placeholders and is restored on your screen; restored details
   are underlined in green.
5. Open the **Ledger** to see the exact text that was sent, the model, where it ran and when.

Nothing in this route is simulated. There is no account to skip: the app uses Firebase Anonymous Authentication. The
sample notes are real published case reports with made-up names and numbers, and every send is a real Gemini call.

To see the safety net: choose **Paste your own note**, tick **Pattern layer only (safe mode)**, paste
`Patient JaneRoe, ref mrn_00482913.` and click **Find identifiers**. The first pass misses the number, the last check
before sending catches it, and **Send** stays off until you hide it. The pattern layer misses the name too: that is
what safe mode's preview is for. Select "JaneRoe" and hide it before you confirm.

If Chrome says Gemini Nano needs downloading, the workspace offers a button (about 4 GB, once). Chrome's own
requirements: about 22 GB free disk, and a GPU with more than 4 GB of memory or 16 GB RAM with 4 cores. An 8 GB
Apple M1 passed in our tests.

## The problem

Doctors already use AI for paperwork. In the American Medical Association's 2024 survey, 66% of US physicians said
they used AI, up from 38% in 2023, and 21% used it for charts, visit notes or billing codes
([AMA](https://www.ama-assn.org/practice-management/digital/2-3-physicians-are-using-health-ai-78-2023)).

The easiest way to do that is to paste the note into a chatbot, and that sends the patient's name, date of birth and
record number to a cloud service. In May 2023 Perth's South Metropolitan Health Service told staff at its five hospitals
that using AI such as ChatGPT with patient information "must cease immediately", after medical notes written with it
were uploaded to patient record systems
([ABC News](https://www.abc.net.au/news/2023-05-28/ama-calls-for-national-regulations-for-ai-in-health/102381314)).
The service later said it was one doctor writing a discharge summary, with no breach of confidential information.
Banning the tools doesn't remove the reason people use them: the time saved is real.

## Why this approach

The cloud model needs the clinical content to write well. It doesn't need to know who the patient is. So the split
is about **who may see what**: the device sees everything, and the cloud sees placeholders.

Most hybrid AI apps use the device to save cost or time and fall back to the cloud when the device can't cope. For
patient notes, that fallback would be the breach. In Subrosa, finding identifiers never falls back to the cloud.
Without a local model it runs in **safe mode**: the pattern layer checks the note, you read the exact text that would
be sent, and nothing leaves until you confirm it.

## What was built

A web app with three screens:

- **Workspace:** paste a note (or load a sample) and find the identifiers on the device. Check what would be sent and
  hide anything that was missed. Then pick a task: summary, discharge letter, explanation for the patient, problem
  list, or your own question. The answer comes back with placeholders and is restored on your screen.
- **Ledger:** every request, written before it is sent: the exact text, the model, where it ran and when. Blocked
  requests are listed too. Real values and restored answers are never stored.
- **Docs:** how it works, what leaves the device, and its limits, for judges and developers.

## How it was built

### Firebase AI Logic

Both halves run through the Firebase AI Logic web SDK (`firebase/ai`, Gemini Developer API backend):

| Step | Where | Mode | Code |
|---|---|---|---|
| Find identifiers in the note and the question | Device (Gemini Nano in Chrome) | `InferenceMode.ONLY_ON_DEVICE` | [`src/ai/ondevice.ts`](src/ai/ondevice.ts) |
| Write the summary, letter, explanation, problem list or answer | Cloud (Gemini, default `gemini-3.5-flash-lite`) | `InferenceMode.ONLY_IN_CLOUD` | [`src/ai/cloud.ts`](src/ai/cloud.ts) |

Each mode is pinned and then checked: every response's `inferenceSource` must match where the step was meant to run,
or the result is rejected. The on-device detector is used only after `LanguageModel.availability()` says the model is
ready, because `ONLY_ON_DEVICE` alone doesn't stop the SDK from failing over on browsers without the API.

### Other Firebase products

- **App Check** with reCAPTCHA Enterprise guards every cloud call ([`src/firebase.ts`](src/firebase.ts)); localhost
  uses the debug provider, which is compiled out of production builds.
- **Anonymous Authentication**, so each visitor is signed in without an account. Every Gemini call carries that
  sign-in alongside App Check, and AI Logic is set to refuse calls without it ([`src/firebase.ts`](src/firebase.ts)).
- **Remote Config** sets the cloud model, temperature, output length and per-task instructions without a redeploy
  ([`src/ai/settings.ts`](src/ai/settings.ts)). It falls back to built-in defaults if it can't be reached.
- **Hosting** serves the app at subrosa.site.

### How a request is protected

1. **Detect on the device.** Gemini Nano reads the note in parts and returns identifier spans; the pattern layer
   ([`src/core/patterns.ts`](src/core/patterns.ts)) adds structured ones: dates, record numbers, phones, emails, IDs.
   The spans are merged.
2. **Replace.** Each identifier becomes a typed placeholder, the same one everywhere it appears
   (`Margaret A. Kowalczyk` becomes `[NAME_1]` in the note and in the question).
3. **Check again.** Just before sending, the whole outgoing text is scanned for every identifier already found,
   whatever its letter case or spacing, and for anything the patterns recognise
   ([`src/core/verify.ts`](src/core/verify.ts)). This catches redaction slips and formatting tricks, such as a record
   number written with an underscore. Any hit blocks the request until the clinician hides it or confirms it
   identifies no one. It can't catch an identifier detection missed altogether.
4. **The clinician reads it.** In every mode, nothing is sent until the clinician has read the exact text and
   confirmed it. That confirmation is the real safety net, and it is bound to a digest of that exact text: changing
   the task, the question or a highlight voids it.
5. **Seal and log.** The confirmed payload is sealed and written to the ledger *before* it is sent
   ([`src/core/request.ts`](src/core/request.ts), [`src/core/ledger.ts`](src/core/ledger.ts)).
6. **Restore locally.** The answer's placeholders are filled back in on the device, and the answer is shown as plain
   text only, never as HTML or links ([`src/ui/render.tsx`](src/ui/render.tsx)). The ledger stores what was sent and
   received with placeholders; real values and restored answers are never stored.

## Results

Two hand-annotated sets of clinical notes adapted from CC BY 4.0 case reports in PubMed Central. The detector was
tuned on the first; the held-out set was written afterwards and committed before the tuned detector ever ran on it.

| Held-out set: 8 notes, 84 identifiers | Identifiers fully hidden | Would have been sent |
|---|---|---|
| Gemini Nano + patterns (Chrome 157, 8 GB Apple M1, median 7.9 s per note) | 94.0% | 5 of 84 |
| Patterns only (safe mode) | 56.0% | 37 of 84 |

The on-device model adds 38 points over patterns alone. Five identifiers still got past it, in 4 of the 8 notes. The
last check is unlikely to catch misses like these, because it only knows what detection found plus the same
patterns. That is why every send, in every mode, waits until the clinician has read the exact text.

The on-device row was measured on 2026-11-23, before three later detector changes: two fixes so the false-positive
filter keeps real names such as "Ana", and a stricter date rule. The patterns-only row is from the current code.
Method, every miss, and the changes made after each run: [`eval/README.md`](eval/README.md).

## Limits

- Detection isn't perfect: on unseen notes about 1 identifier in 17 slipped through the detector, and the last check
  can't catch those. Read the exact text before you confirm, especially in safe mode.
- Known misses include dates written with spaces or underscores, names written without spaces, a surname on its own,
  and some international phone formats. See [`eval/README.md`](eval/README.md).
- The test sets are 22 notes written by one person; treat per-type numbers as indicative.
- App Check's reCAPTCHA Enterprise runs Google's script on the same page as the note. The page's
  Content-Security-Policy ([`firebase.json`](firebase.json)) only lets it connect to Firebase and reCAPTCHA hosts.
- This is a hackathon prototype, not a certified medical device or a compliance tool. Don't paste real patient data
  into a deployment you don't control.

## Run it locally

Requirements: Node 24.12 or later, and a Firebase project with AI Logic (Gemini Developer API), App Check,
Anonymous Authentication and a web app registered.

```bash
npm install
cp .env.example .env.local   # fill in the web app config from the Firebase console
npm run dev                   # http://localhost:5173
```

On localhost App Check uses its debug provider. Leave `VITE_APPCHECK_DEBUG_TOKEN` empty on the first run, copy the
token the SDK prints in the browser console, and register it under App Check > Apps > Manage debug tokens.

Tests, the type check and the evaluation need no Firebase project and no network:

| Command | What it does |
|---|---|
| `npm run check` | All of the next three: type check, tests and evaluation |
| `npm test` | Unit and property tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run eval` | Scores both test sets with the pattern layer only |
| `npm run build` | Type-checks and builds the production bundle into `dist/` |
| `npm run preview` | Serves the production build on port 4173 |

The on-device evaluation runs in the browser: start the dev server and open `/dev/eval.html` in Chrome with Gemini
Nano available.

## Where things are

```
src/ai/        Firebase AI Logic: on-device detection, cloud tasks, Remote Config settings
src/core/      Detection merge, placeholders, the final check, request sealing, the ledger (no UI, fully tested)
src/ui/        React app: overview, workspace, ledger, docs
src/eval/      Scoring for the test sets
eval/          Annotated test notes, results and method
test/          Vitest suites
dev/           Browser harnesses for detection, tasks and the on-device evaluation
spikes/        The phase 0 check that Gemini Nano works through Firebase AI Logic in a web page
docs/          Screenshots used in this README
```

## What's next

- A **browser extension** that applies the same on-device redaction inside the tools clinicians already use, so the
  protection travels with them instead of requiring a separate page.
- A Vertex AI backend option for organisations that need their cloud provider's data agreements.
- More test notes from more writers and more countries' identifier formats.

## Built during the contest

Everything in this repository was written during the submission period, starting with the platform check on
2026-11-20. The commit history shows how it was built.

## Data and licence

Sample and test notes adapt the case sections of open-access case reports (CC BY 4.0); each note credits its source
and says what was changed. Patient names, record numbers and contact details are made up; a few notes keep a date,
age or place from the published case, and each says which.

Code licensed under the [Apache License 2.0](LICENSE).
