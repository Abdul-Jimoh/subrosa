import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router";
import { Arrow, Chip } from "../components";
import { gsap, reducedMotion } from "../motion";

/** Lines 1–4 of sample note 01 (synthetic identifiers). [text, type] marks an identifier. */
const DEMO: Array<string | [string, string, string]> = [
  "Patient: ", ["Margaret A. Kowalczyk", "NAME", "[NAME_1]"], "   MRN: ", ["40027715", "MRN", "[MRN_1]"], "\n",
  "DOB: ", ["02/11/1954", "DATE", "[DATE_1]"], "   Arrival: ", ["10/03/2025", "DATE", "[DATE_2]"], "\n",
  "PCP: ", ["Helen Brandt", "NAME", "[NAME_3]"], ", ", ["Westfield Family Practice", "LOCATION", "[LOCATION_1]"], "\n",
  "71-year-old woman, 1 week of worsening dyspnea. Daughter ", ["Ania", "NAME", "[NAME_4]"], " is the contact: ",
  ["(312) 555-0142", "PHONE", "[PHONE_1]"], ".",
];

const STEPS = [
  {
    n: "01", title: "Found on your computer", where: <Chip tone="local">This computer</Chip>,
    body: "Chrome's built-in Gemini Nano reads the note on the device, and a pattern layer catches structured IDs: dates, record numbers, phones.",
  },
  {
    n: "02", title: "Swapped for placeholders", where: <Chip tone="local">This computer</Chip>,
    body: "Each person, date and number becomes a typed placeholder, the same one every time. A last check blocks anything that still looks like an identifier.",
  },
  {
    n: "03", title: "Reasoned in the cloud", where: <Chip tone="cloud">Cloud</Chip>,
    body: "Gemini writes the summary, letter or answer from text that names no one. Firebase App Check guards the call.",
  },
  {
    n: "04", title: "Restored on your screen", where: <Chip tone="local">This computer</Chip>,
    body: "Real details are filled back in locally and marked. The ledger keeps the exact text that left, request by request.",
  },
];

export default function Landing() {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!root.current || reducedMotion()) return;
    const ctx = gsap.context(() => {
      const intro = gsap.timeline({ defaults: { ease: "power4.out" } });
      intro
        .from(".hero-title .line > span", { yPercent: 110, duration: 1.1, stagger: 0.09 })
        .from(".hero .eyebrow", { opacity: 0, y: 10, duration: 0.6 }, 0.1)
        .from(".hero-sticker", { scale: 0.4, opacity: 0, rotate: -24, duration: 0.8, ease: "back.out(2)", stagger: 0.12 }, 0.55)
        .from(".hero-foot > *", { opacity: 0, y: 22, duration: 0.8, stagger: 0.1 }, 0.5);

      // The demo: each identifier lights up on the left, then its placeholder lands on the right.
      const demo = gsap.timeline({ repeat: -1, repeatDelay: 2.2, delay: 1.2 });
      const pairs = gsap.utils.toArray<HTMLElement>(".demo-local [data-i]");
      const lit = (on: boolean, els: HTMLElement[]) => () => els.forEach((el) => el.classList.toggle("on", on));
      demo.set(".demo-cloud [data-i]", { opacity: 0, y: 6 }).call(lit(false, pairs));
      pairs.forEach((el) => {
        const i = el.dataset.i!;
        demo
          .call(lit(true, [el]), undefined, "+=0.25")
          .to(`.demo-cloud [data-i="${i}"]`, { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" }, "+=0.15");
      });
      demo.to({}, { duration: 2.6 }).to(".demo-cloud [data-i]", { opacity: 0, duration: 0.4 }).call(lit(false, pairs));

      gsap.utils.toArray<HTMLElement>(".reveal").forEach((el) => {
        gsap.from(el, { opacity: 0, y: 36, duration: 0.9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 86%" } });
      });
      gsap.from(".step", { opacity: 0, y: 40, duration: 0.8, stagger: 0.12, ease: "power3.out", scrollTrigger: { trigger: ".steps", start: "top 80%" } });
      gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
        const end = Number(el.dataset.count);
        const dec = Number(el.dataset.dec ?? 0);
        const obj = { v: 0 };
        gsap.to(obj, {
          v: end, duration: 1.6, ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 88%" },
          onUpdate: () => (el.textContent = obj.v.toFixed(dec)),
        });
      });
      gsap.from(".cta-band", { clipPath: "inset(12% 6% 12% 6% round 32px)", duration: 1.2, ease: "power3.out", scrollTrigger: { trigger: ".cta-band", start: "top 85%" } });
    }, root);
    return () => ctx.revert();
  }, []);

  let k = 0;
  const local = DEMO.map((d) => {
    if (typeof d === "string") return d;
    const i = k++;
    return (
      <span key={i} data-i={i} className="tok on" style={{ ["--hl" as string]: `var(--t-${tint(d[1])})` }}>
        {d[0]}
      </span>
    );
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
        <div className="wrap">
          <span className="eyebrow">Hybrid AI for patient notes</span>
          <h1 className="hero-title">
            <span className="line"><span>What the cloud</span></span>
            <span className="line"><span>never <em>sees.</em></span></span>
          </h1>
          <span className="hero-sticker sticker sticker-rose" style={{ top: "clamp(70px, 13vw, 200px)", right: "clamp(12px, 9vw, 160px)" }}>
            On-device detection
          </span>
          <span className="hero-sticker sticker" style={{ top: "clamp(150px, 26vw, 380px)", right: "clamp(40px, 22vw, 380px)", transform: "rotate(5deg)" }}>
            No account. No server copy.
          </span>
          <div className="hero-foot">
            <p className="hero-lede">
              Use Gemini on clinical notes without the patient's identity leaving your computer. Names, dates and numbers are
              found and swapped on the device, and put back only on your screen.
            </p>
            <div className="hero-actions">
              <Link to="/app?sample=tamponade" className="btn btn-primary">
                Try a sample note <Arrow />
              </Link>
              <Link to="/docs#judges" className="btn">How to evaluate it</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap" style={{ paddingBottom: "clamp(56px, 8vw, 120px)" }}>
        <div className="demo reveal" aria-label="Example: identifiers in a note and the placeholders that replace them">
          <div className="demo-side demo-local">
            <div className="row" style={{ marginBottom: 14 }}>
              <Chip tone="local">This computer</Chip>
              <span className="muted" style={{ fontSize: 13 }}>Sample note · synthetic identifiers</span>
            </div>
            <p className="demo-note">{local}</p>
          </div>
          <div className="demo-divide" aria-hidden="true">
            <span className="sticker sticker-rose">Only placeholders cross</span>
          </div>
          <div className="demo-side demo-cloud">
            <div className="row" style={{ marginBottom: 14 }}>
              <Chip tone="cloud">Sent to Gemini</Chip>
            </div>
            <p className="demo-note">{cloud}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="reveal">
              <span className="eyebrow">How it works</span>
              <h2 className="section-title">Split by what <em>each side</em> should know.</h2>
            </div>
            <p className="section-lede reveal">
              Most hybrid apps fall back to the cloud when the device can't cope. Here that would be a breach, so it never
              happens: without a local model, Subrosa runs in safe mode and asks you before anything is sent.
            </p>
          </div>
          <div className="steps">
            {STEPS.map((s) => (
              <div className="step" key={s.n}>
                <span className="step-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
                <div className="where">{s.where}</div>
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
              <h2 className="section-title">Tested on notes it <em>never saw.</em></h2>
            </div>
            <p className="section-lede reveal">
              8 held-out notes with 84 synthetic identifiers, written after tuning stopped. Run on Chrome's Gemini Nano on an
              8 GB laptop. It isn't perfect, which is why you see every request before and after it leaves.
            </p>
          </div>
          <div className="stats">
            <div className="stat">
              <div className="stat-num"><span data-count="94" data-dec="0">94</span>%</div>
              <div className="stat-label">of identifiers hidden on the held-out notes, on-device model plus patterns.</div>
            </div>
            <div className="stat">
              <div className="stat-num"><span data-count="5">5</span>/84</div>
              <div className="stat-label">would still have been sent. Each one is listed in the evaluation, with what we did about it.</div>
            </div>
            <div className="stat">
              <div className="stat-num"><span data-count="56">56</span>%</div>
              <div className="stat-label">with the pattern layer alone (safe mode), so safe mode always shows you the text before sending.</div>
            </div>
          </div>
          <p className="reveal" style={{ marginTop: 28 }}>
            <Link to="/docs#evaluation" className="btn btn-sm">Read the evaluation</Link>
          </p>
        </div>
      </section>

      <section className="wrap" style={{ paddingBottom: "clamp(56px, 8vw, 120px)" }}>
        <div className="cta-band">
          <span className="eyebrow" style={{ color: "inherit" }}>Two minutes, no sign-up</span>
          <h2 className="section-title">Open a sample note and <em>watch what leaves.</em></h2>
          <p>Best in desktop Chrome, where detection runs on Gemini Nano. Other browsers get safe mode, which works too.</p>
          <div className="row" style={{ marginTop: 26 }}>
            <Link to="/app?sample=tamponade" className="btn btn-primary">Open the workspace <Arrow /></Link>
            <Link to="/ledger" className="btn" style={{ background: "transparent", color: "inherit" }}>See the ledger</Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function tint(type: string): string {
  if (type === "NAME") return "name";
  if (type === "DATE" || type === "AGE") return "date";
  if (type === "LOCATION") return "place";
  if (["PHONE", "FAX", "EMAIL", "URL", "IP"].includes(type)) return "contact";
  return "id";
}
export { tint };
