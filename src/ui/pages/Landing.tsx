import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router";
import { Arrow, Chip } from "../components";
import { HeroArt } from "../HeroArt";
import { gsap, reducedMotion } from "../motion";

/** The start of sample note 01 (synthetic identifiers). [text, type, placeholder] marks an identifier. */
const DEMO: Array<string | [string, string, string]> = [
  "Patient: ", ["Margaret A. Kowalczyk", "NAME", "[NAME_1]"], "\nMRN: ", ["40027715", "MRN", "[MRN_1]"],
  "   DOB: ", ["02/11/1954", "DATE", "[DATE_1]"], "\nPCP: ", ["Helen Brandt", "NAME", "[NAME_2]"], ", ",
  ["Westfield Family Practice", "LOCATION", "[LOCATION_1]"], "\n\n71-year-old woman, one week of worsening dyspnea. Daughter ",
  ["Ania", "NAME", "[NAME_3]"], " is the contact: ", ["(312) 555-0142", "PHONE", "[PHONE_1]"], ".",
];

const STEPS = [
  { n: "01", title: "Found on your device", tone: "local" as const, where: "This device",
    body: "Chrome's built-in Gemini Nano reads the note on the device. A pattern layer catches structured IDs: dates, record numbers, phones." },
  { n: "02", title: "Swapped for placeholders", tone: "local" as const, where: "This device",
    body: "Each person, date and number becomes a typed placeholder, the same one every time. You read the exact text before anything is sent." },
  { n: "03", title: "Written in the cloud", tone: "cloud" as const, where: "Cloud",
    body: "Gemini writes the summary, letter or answer from text that names no one. Firebase App Check guards every call." },
  { n: "04", title: "Restored on your screen", tone: "local" as const, where: "This device",
    body: "Real details are filled back in locally and marked. The ledger keeps the exact text that left, request by request." },
];

export default function Landing() {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!root.current || reducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.timeline({ defaults: { ease: "power4.out" } })
        .from(".hero .line > span", { yPercent: 110, duration: 1, stagger: 0.08 })
        .from(".hero .eyebrow", { opacity: 0, y: 8, duration: 0.5 }, 0.05)
        .from([".hero .lede", ".hero-actions"], { opacity: 0, y: 18, duration: 0.7, stagger: 0.08 }, 0.35)
        .from(".hero-art", { opacity: 0, y: 24, duration: 0.9, ease: "power3.out" }, 0.4)
        .from(".demo", { opacity: 0, y: 30, duration: 0.9 }, 0.45);

      // Each identifier and its placeholder light up together, one pair at a time. Both sides always show their text.
      const pairs = gsap.utils.toArray<HTMLElement>(".demo-local [data-i]");
      const demo = gsap.timeline({ repeat: -1, delay: 1.4 });
      pairs.forEach((el) => {
        const twin = root.current!.querySelector(`.demo-cloud [data-i="${el.dataset.i}"]`);
        demo
          .call(() => { el.classList.add("pulse"); twin?.classList.add("pulse"); })
          .to({}, { duration: 1.1 })
          .call(() => { el.classList.remove("pulse"); twin?.classList.remove("pulse"); });
      });
      demo.to({}, { duration: 1 });

      gsap.utils.toArray<HTMLElement>(".reveal").forEach((el) => {
        gsap.from(el, { opacity: 0, y: 32, duration: 0.8, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 88%" } });
      });
      gsap.from(".step", { opacity: 0, y: 36, duration: 0.7, stagger: 0.1, ease: "power3.out", scrollTrigger: { trigger: ".steps", start: "top 85%" } });
      gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
        const end = Number(el.dataset.count);
        const obj = { v: 0 };
        el.textContent = "0";
        gsap.to(obj, {
          v: end, duration: 1.4, ease: "power2.out", scrollTrigger: { trigger: el, start: "top 90%" },
          onUpdate: () => (el.textContent = String(Math.round(obj.v))),
        });
      });
    }, root);
    return () => ctx.revert();
  }, []);

  let k = 0;
  const local = DEMO.map((d) => {
    if (typeof d === "string") return d;
    const i = k++;
    return <span key={i} data-i={i} className={`tok tok-${d[1]}`}>{d[0]}</span>;
  });
  k = 0;
  const cloud = DEMO.map((d) => {
    if (typeof d === "string") return d;
    const i = k++;
    return <span key={i} data-i={i} className="ph">{d[2]}</span>;
  });

  return (
    <div ref={root}>
      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-head">
            <span className="eyebrow">Hybrid AI for patient notes</span>
            <h1 className="h1">
              <span className="line"><span>Protect your</span></span>
              <span className="line"><span>patients' identity</span></span>
              <span className="line"><span>before the note</span></span>
              <span className="line"><span>reaches the cloud.</span></span>
            </h1>
          </div>
          <div className="hero-text">
            <p className="lede">
              Use Gemini on clinical notes without sending who the patient is. Names, dates and record numbers are found
              and replaced on your device, you read exactly what will be sent, and the real details come back only on
              your screen.
            </p>
            <div className="hero-actions">
              <Link to="/app?sample=tamponade" className="btn btn-primary">Try a sample note <Arrow /></Link>
              <Link to="/docs#judges" className="btn">How to evaluate it</Link>
            </div>
            <ul className="hero-facts">
              <li>Found on the device</li>
              <li>No account needed</li>
              <li>Every request logged</li>
            </ul>
          </div>
          <div className="hero-figure"><HeroArt /></div>
        </div>
      </section>

      <section className="wrap" aria-label="Example: a note and what is sent">
        <div className="demo">
          <span className="demo-badge sticker">Only placeholders cross this line</span>
          <div className="demo-side demo-local">
            <div className="demo-head"><Chip tone="local">This device</Chip><span>Sample note, synthetic identifiers</span></div>
            <p className="demo-note">{local}</p>
          </div>
          <div className="demo-side demo-cloud">
            <div className="demo-head"><Chip tone="cloud">Sent to Gemini</Chip><span>Shortened example</span></div>
            <p className="demo-note">{cloud}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="reveal">
              <span className="eyebrow">How it works</span>
              <h2 className="h2">Each side only knows what it needs.</h2>
            </div>
            <p className="lede reveal">
              Most hybrid apps fall back to the cloud when the device can't cope. With patient notes that would be a breach,
              so Subrosa never does it: without a local model it runs in safe mode and asks you before anything is sent.
            </p>
          </div>
          <div className="steps">
            {STEPS.map((s) => (
              <div className="step" key={s.n}>
                <span className="step-n">{s.n}</span>
                <h3 className="h3">{s.title}</h3>
                <p>{s.body}</p>
                <div className="where"><Chip tone={s.tone}>{s.where}</Chip></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="reveal">
              <span className="eyebrow">Measured, not claimed</span>
              <h2 className="h2">Tested on notes it had never seen.</h2>
            </div>
            <p className="lede reveal">
              8 held-out notes with 84 identifiers marked by hand, written after tuning stopped and run with Chrome's Gemini Nano
              on an 8 GB laptop. It isn't perfect, which is why you see every request before and after it leaves.
            </p>
          </div>
          <div className="stats">
            <div className="stat">
              <div className="stat-num"><span data-count="94">94</span>%</div>
              <p className="stat-label">of identifiers hidden on the held-out notes, by the on-device model and patterns together.</p>
            </div>
            <div className="stat">
              <div className="stat-num"><span data-count="5">5</span> of 84</div>
              <p className="stat-label">would still have been sent. Each is listed in the evaluation, with what changed afterwards.</p>
            </div>
            <div className="stat">
              <div className="stat-num"><span data-count="56">56</span>%</div>
              <p className="stat-label">with the pattern layer alone. That's why safe mode always shows you the text before sending.</p>
            </div>
          </div>
          <div className="reveal" style={{ marginTop: 32 }}>
            <Link to="/docs#evaluation" className="btn">Read the evaluation <Arrow /></Link>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="reveal">
              <span className="eyebrow">Safe mode</span>
              <h2 className="h2">No local model? Nothing leaves without you.</h2>
            </div>
            <p className="lede reveal">Safari, Firefox and phones don't have Chrome's on-device model. Subrosa still works there, with you in the loop.</p>
          </div>
          <div className="safe-grid">
            <div className="safe-card reveal" style={{ background: "var(--local-tint)" }}>
              <Chip tone="local">Step 1</Chip>
              <h3 className="h3">The pattern layer checks the note</h3>
              <p>Dates, record numbers, phones, emails and labelled names are found on your device.</p>
            </div>
            <div className="safe-card reveal" style={{ background: "var(--amber-tint)" }}>
              <Chip tone="amber">Step 2</Chip>
              <h3 className="h3">You read exactly what would be sent</h3>
              <p>Every replacement is shown next to the original. Hide anything it missed with one click.</p>
            </div>
            <div className="safe-card reveal" style={{ background: "var(--surface)", border: "1px solid var(--line)" }}>
              <Chip>Step 3</Chip>
              <h3 className="h3">You confirm that exact text</h3>
              <p>Change anything and the confirmation no longer counts. The ledger records that you confirmed.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap">
        <div className="cta-card reveal">
          <div>
            <span className="eyebrow">Two minutes, no sign-up</span>
            <h2 className="h2" style={{ marginTop: 16 }}>Open a sample note and watch what leaves.</h2>
            <p className="lede" style={{ marginTop: 16 }}>Best in desktop Chrome, where detection runs on Gemini Nano. Every other browser gets safe mode.</p>
          </div>
          <div className="actions">
            <Link to="/app?sample=tamponade" className="btn btn-primary">Open the workspace <Arrow /></Link>
            <Link to="/ledger" className="btn">See the ledger</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
