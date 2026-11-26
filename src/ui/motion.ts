/**
 * Motion: GSAP for animation, Lenis for smooth scrolling, both driven by one ticker. Everything is skipped when the
 * visitor asks for reduced motion; content is always visible without JavaScript animation having run.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

export const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let lenis: Lenis | undefined;

export function startSmoothScroll(): void {
  if (lenis || reducedMotion()) return;
  lenis = new Lenis({ lerp: 0.11, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis?.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

export function scrollToTop(smooth = false): void {
  const glide = smooth && !reducedMotion();
  if (lenis) lenis.scrollTo(0, { immediate: !glide });
  else window.scrollTo({ top: 0, behavior: glide ? "smooth" : "auto" });
}

export function scrollToId(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { offset: -88 });
  else el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

/** Freezes page scrolling while an overlay (the mobile menu) is open. */
export function lockScroll(on: boolean): void {
  document.body.classList.toggle("menu-open", on);
  if (lenis) (on ? lenis.stop() : lenis.start());
}

export { gsap, ScrollTrigger };
