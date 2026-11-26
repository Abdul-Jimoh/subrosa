import { useLayoutEffect, useRef } from "react";
import { gsap, reducedMotion } from "./motion";

/** The idea in one picture: a note on this computer, a rose line it can't cross with identifiers, and the same note in
 *  the cloud with placeholders. A scan passes over the note and each placeholder appears as its row is checked. */
type Kind = "g" | "NAME" | "DATE" | "LOCATION" | "MRN" | "PHONE";
const ROWS: Array<Array<[number, Kind]>> = [
  [[52, "g"], [100, "NAME"]],
  [[34, "g"], [62, "MRN"], [18, "g"], [54, "DATE"]],
  [[124, "g"], [50, "g"]],
  [[80, "g"], [100, "LOCATION"]],
  [[150, "g"]],
  [[66, "g"], [64, "NAME"], [44, "g"]],
  [[110, "g"], [70, "g"]],
  [[38, "g"], [96, "PHONE"], [40, "g"]],
  [[128, "g"]],
];
const TINT: Record<Exclude<Kind, "g">, string> = {
  NAME: "var(--t-name)", DATE: "var(--t-date)", LOCATION: "var(--t-place)", MRN: "var(--t-id)", PHONE: "var(--t-contact)",
};
const GAP = 6, PAD = 22, TOP = 92, STEP = 30;

function label(kind: Kind, n: Map<Kind, number>): string {
  const i = (n.get(kind) ?? 0) + 1;
  n.set(kind, i);
  return `[${kind}_${i}]`;
}

export function HeroArt() {
  const root = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    if (!root.current) return;
    const ctx = gsap.context(() => {
      const rows = gsap.utils.toArray<SVGGElement>(".art-ph-row");
      if (reducedMotion()) return;
      gsap.set(rows, { opacity: 0 });
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.6, delay: 1.2 });
      tl.set(".art-scan", { opacity: 1 })
        .fromTo(".art-scan", { y: 0 }, { y: STEP * (ROWS.length - 1) + 16, duration: 3, ease: "none" }, 0);
      rows.forEach((r, i) => tl.to(r, { opacity: 1, duration: 0.35, ease: "power2.out" }, 0.15 + i * (3 / ROWS.length)));
      tl.to(".art-scan", { opacity: 0, duration: 0.3 }, 3)
        .to({}, { duration: 2.2 })
        .to(rows, { opacity: 0, duration: 0.4, stagger: 0.03 });
    }, root);
    return () => ctx.revert();
  }, []);

  const counts = new Map<Kind, number>();
  return (
    <svg ref={root} className="hero-art" viewBox="0 0 540 400" role="img" aria-label="A note on this computer with names and dates highlighted, and the copy sent to the cloud with placeholders instead.">
      <defs>
        <clipPath id="art-clip-a"><rect x="0" y="20" width="236" height="360" rx="18" /></clipPath>
        <clipPath id="art-clip-b"><rect x="304" y="20" width="236" height="360" rx="18" /></clipPath>
        <linearGradient id="art-scan-g" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--rose)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--rose)" stopOpacity="0.16" />
        </linearGradient>
      </defs>

      {/* This computer */}
      <rect x="0.5" y="20.5" width="235" height="359" rx="18" fill="var(--surface)" stroke="var(--line-strong)" />
      <circle cx={PAD + 4} cy="54" r="4" fill="var(--local)" />
      <text x={PAD + 16} y="58" className="art-label" fill="var(--local)">This computer</text>
      <g clipPath="url(#art-clip-a)">
        {ROWS.map((row, i) => {
          let x = PAD;
          return row.map(([w, kind], j) => {
            const el = kind === "g"
              ? <rect key={`${i}-${j}`} x={x} y={TOP + i * STEP - 4} width={w} height="8" rx="4" fill="var(--line)" />
              : <rect key={`${i}-${j}`} x={x} y={TOP + i * STEP - 9} width={w} height="18" rx="5" fill={TINT[kind]} />;
            x += w + GAP;
            return el;
          });
        })}
        <g className="art-scan" opacity="0">
          <rect x="0" y={TOP - 46} width="236" height="34" fill="url(#art-scan-g)" />
          <rect x="0" y={TOP - 13} width="236" height="1.5" fill="var(--rose)" />
        </g>
      </g>

      {/* The line only placeholders cross */}
      <line x1="270" x2="270" y1="0" y2="400" stroke="var(--rose)" strokeWidth="1.5" strokeDasharray="4 6" />
      <circle cx="270" cy="200" r="21" fill="var(--rose)" />
      <path d="M270 188c2.6 2.2 4.3 4.6 4.3 7.2a4.3 4.3 0 0 1-4.3 4.5 4.3 4.3 0 0 1-4.3-4.5c0-2.6 1.7-5 4.3-7.2Z" fill="#fff" />
      <path d="M270 199.7v4.8M267 202.3h6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />

      {/* Cloud */}
      <rect x="304.5" y="20.5" width="235" height="359" rx="18" fill="var(--cloud)" stroke="var(--cloud-line)" />
      <circle cx={304 + PAD + 4} cy="54" r="4" fill="var(--cloud-ink)" />
      <text x={304 + PAD + 16} y="58" className="art-label" fill="var(--cloud-ink)">Sent to Gemini</text>
      <g clipPath="url(#art-clip-b)">
        {ROWS.map((row, i) => {
          let x = 304 + PAD;
          const bars: React.ReactNode[] = [];
          const phs: React.ReactNode[] = [];
          row.forEach(([w, kind], j) => {
            if (kind === "g") {
              bars.push(<rect key={j} x={x} y={TOP + i * STEP - 4} width={w} height="8" rx="4" fill="var(--cloud-line)" />);
              x += w + GAP;
            } else {
              const t = label(kind, counts);
              const pw = t.length * 6.1 + 12;
              phs.push(
                <g key={j}>
                  <rect x={x + 0.5} y={TOP + i * STEP - 8.5} width={pw - 1} height="17" rx="4" fill="var(--surface)" stroke="var(--cloud-line)" />
                  <text x={x + pw / 2} y={TOP + i * STEP + 3.5} className="art-ph" textAnchor="middle">{t}</text>
                </g>,
              );
              x += pw + GAP;
            }
          });
          return (
            <g key={i}>
              {bars}
              <g className="art-ph-row">{phs}</g>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
