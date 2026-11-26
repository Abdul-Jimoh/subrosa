import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { gsap, reducedMotion, scrollToTop, ScrollTrigger } from "./motion";

export function RoseMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--rose)" />
      <path d="M16 7c3 2.6 5 5.4 5 8.4A5 5 0 0 1 16 20.6a5 5 0 0 1-5-5.2C11 12.4 13 9.6 16 7Z" fill="var(--paper)" />
      <path d="M16 20.6V26M12.5 23.5h7" stroke="var(--paper)" strokeWidth="1.8" strokeLinecap="round" />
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
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className="site-header" data-scrolled={scrolled}>
      <div className="wrap">
        <Link to="/" className="brand" aria-label="Subrosa home">
          <RoseMark />
          <span className="brand-name">Subrosa</span>
        </Link>
        <button className="btn btn-sm menu-btn" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : "Menu"}
        </button>
        <nav id="site-nav" className="pill-chain" data-open={open} aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        {pathname !== "/app" && (
          <Link to="/app?sample=tamponade" className="btn btn-dark header-cta">
            Try a sample note <Arrow />
          </Link>
        )}
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <span>Subrosa · Apache-2.0 · Every sample note uses synthetic identifiers.</span>
        <nav aria-label="Footer">
          <Link to="/docs#judges">For judges</Link>
          <Link to="/docs#evaluation">Evaluation</Link>
          <Link to="/docs#developers">Developers</Link>
          <Link to="/docs#about">About</Link>
        </nav>
      </div>
    </footer>
  );
}

/** Page frame: header, a short fade-up on every route change, and scroll reset (or jump to a #hash). */
export function Layout() {
  const { pathname, hash } = useLocation();
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (hash) {
      requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }));
    } else {
      scrollToTop();
    }
    if (main.current && !reducedMotion()) {
      gsap.fromTo(main.current, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out", clearProps: "transform" });
    }
    requestAnimationFrame(() => ScrollTrigger.refresh());
  }, [pathname, hash]);
  return (
    <>
      <a className="visually-hidden" href="#main">Skip to content</a>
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
