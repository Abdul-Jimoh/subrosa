import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { gsap, lockScroll, reducedMotion, scrollToTop, ScrollTrigger } from "./motion";

export function RoseMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--rose)" />
      <path d="M16 7c3 2.6 5 5.4 5 8.4A5 5 0 0 1 16 20.6a5 5 0 0 1-5-5.2C11 12.4 13 9.6 16 7Z" fill="#fff" />
      <path d="M16 20.6V26M12.5 23.5h7" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Arrow() {
  return (
    <span className="arrow" aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 9 9 3M4 3h5v5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
    </span>
  );
}

const NAV = [
  { to: "/", label: "Overview", end: true },
  { to: "/app", label: "Workspace" },
  { to: "/ledger", label: "Ledger" },
  { to: "/docs", label: "Docs" },
];

function Header() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { pathname } = useLocation();
  const overlay = useRef<HTMLDivElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    const close = () => window.innerWidth >= 1024 && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", esc);
    };
  }, []);

  useLayoutEffect(() => {
    const el = overlay.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      tl.current = gsap
        .timeline({ paused: true })
        .set(el, { visibility: "visible" })
        .to(el, { clipPath: "inset(0 0 0% 0)", duration: reducedMotion() ? 0 : 0.55, ease: "power3.inOut" })
        .from("nav a", { yPercent: 60, opacity: 0, duration: reducedMotion() ? 0 : 0.45, stagger: 0.05, ease: "power3.out" }, "-=0.2")
        .from(".menu-foot", { opacity: 0, duration: reducedMotion() ? 0 : 0.3 }, "-=0.2");
    }, el);
    return () => ctx.revert();
  }, []);
  useEffect(() => {
    lockScroll(open);
    if (open) tl.current?.timeScale(1).play();
    else tl.current?.timeScale(1.6).reverse();
  }, [open]);

  return (
    <>
    <header className="site-header" data-scrolled={scrolled || open}>
      <div className="wrap">
        <Link to="/" className="brand" aria-label="Subrosa home">
          <RoseMark />
          <span className="brand-name">Subrosa</span>
        </Link>
        <div className="nav-desktop">
          <nav className="pill-chain" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>
            ))}
          </nav>
          <Link to="/app?sample=tamponade" className="btn btn-primary header-cta">Try a sample note <Arrow /></Link>
        </div>
        <button className="burger" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
          <span /><span />
        </button>
      </div>
    </header>
      <div id="mobile-menu" className="menu-overlay" ref={overlay} aria-hidden={!open} inert={!open}>
        <nav aria-label="Main">
          {NAV.map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
              <span className="n">0{i + 1}</span>
            </NavLink>
          ))}
        </nav>
        <div className="menu-foot">
          <Link to="/app?sample=tamponade" className="btn btn-primary">Try a sample note <Arrow /></Link>
          <p className="muted small">No account needed. Sample notes use made-up patient names and record numbers.</p>
        </div>
      </div>
    </>
  );
}

/** What this browser's ledger says, read straight from storage so the footer doesn't load Firebase. */
function useLedgerSummary(): { sent: number; last?: string } {
  const [v, setV] = useState<{ sent: number; last?: string }>({ sent: 0 });
  const { pathname } = useLocation();
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("subrosa.ledger.v1") ?? "[]") as Array<{ outcome?: string; at?: string }>;
      const sent = list.filter((e) => e.outcome === "sent");
      const at = sent.map((e) => e.at ?? "").sort().pop();
      setV({ sent: sent.length, last: at ? new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : undefined });
    } catch {
      setV({ sent: 0 });
    }
  }, [pathname]);
  return v;
}

function Footer() {
  const ledger = useLedgerSummary();
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-top">
          <div className="footer-brand">
            <Link to="/" className="brand" aria-label="Subrosa home">
              <RoseMark />
              <span className="brand-name">Subrosa</span>
            </Link>
            <p>Cloud AI for patient notes. Identifiers are found and replaced on your computer, and put back only on your screen.</p>
          </div>
          <div className="footer-col">
            <h4>Product</h4>
            <ul>
              <li><Link to="/app?sample=tamponade">Workspace</Link></li>
              <li><Link to="/ledger">Ledger</Link></li>
              <li><Link to="/docs#safe-mode">Safe mode</Link></li>
            </ul>
          </div>
          <div className="footer-col">
            <h4>Docs</h4>
            <ul>
              <li><Link to="/docs#judges">For judges</Link></li>
              <li><Link to="/docs#what-leaves">What leaves</Link></li>
              <li><Link to="/docs#developers">Developers</Link></li>
            </ul>
          </div>
          <div className="footer-col">
            <h4>Project</h4>
            <ul>
              <li><Link to="/docs#evaluation">Evaluation</Link></li>
              <li><Link to="/docs#limits">Limits</Link></li>
              <li><Link to="/docs#about">About and licence</Link></li>
            </ul>
          </div>
        </div>

        <div className="footer-status">
          <div>
            <span className="footer-k">This browser's ledger</span>
            <Link to="/ledger" className="footer-v">{ledger.sent === 0 ? "No requests sent yet" : `${ledger.sent} request${ledger.sent === 1 ? "" : "s"} sent`}</Link>
          </div>
          <div>
            <span className="footer-k">Last request</span>
            <span className="footer-v">{ledger.last ?? "None"}</span>
          </div>
          <div>
            <span className="footer-k">Where the ledger lives</span>
            <span className="footer-v">Only in this browser</span>
          </div>
          <button className="btn btn-sm footer-top-btn" onClick={() => scrollToTop(true)}>
            Back to top
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>

        <div className="footer-mark" aria-hidden="true">Subrosa</div>

        <div className="footer-bottom">
          <span>Apache-2.0. Sample notes use made-up patient names and record numbers.</span>
          <span>Built with Chrome's built-in AI and Firebase AI Logic for #BuildHybridAI 2026.</span>
        </div>
      </div>
    </footer>
  );
}

/** Page frame: header, a short fade on every route change, and scroll reset (or jump to a #hash). */
export function Layout() {
  const { pathname, hash } = useLocation();
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }));
    else scrollToTop();
    if (main.current && !reducedMotion()) {
      gsap.fromTo(main.current, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.45, ease: "power2.out", clearProps: "transform,opacity" });
    }
    requestAnimationFrame(() => ScrollTrigger.refresh());
  }, [pathname, hash]);
  return (
    <>
      <a className="visually-hidden skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main" ref={main}>
        <Outlet />
      </main>
      {pathname !== "/app" && <Footer />}
    </>
  );
}

export function Chip({ tone, children }: { tone?: "local" | "amber" | "danger" | "cloud"; children: ReactNode }) {
  return (
    <span className={`chip${tone ? ` chip-${tone}` : ""}`}>
      <span className="dot" aria-hidden="true" />
      {children}
    </span>
  );
}
