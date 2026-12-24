import { useEffect } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);
// Mobile URL-bar show/hide is a window resize; refreshing triggers mid-swipe snaps
// active scrubs (the first-scroll jump). Real orientation/size changes still refresh.
ScrollTrigger.config({ ignoreMobileResize: true });
// Unspecified tweens already feel right (calm workhorse), replacing the uniform power3.out.
gsap.defaults({ ease: 'power2.out', duration: 0.6 });

// The live Lenis instance (null before mount, after unmount, and under reduced motion), so
// in-page anchors can scroll through the same smoothing the page scrolls with.
let currentLenis = null;
export function getLenis() {
  return currentLenis;
}

/**
 * The one scroll setup shared by every page entry (landing + legal pages):
 * Lenis smoothing driven from the single GSAP ticker, ScrollTrigger kept in
 * sync, and a settle-refresh once fonts/layout land. Respects reduced motion.
 */
export function useSmoothScroll() {
  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Recompute trigger positions once fonts/layout settle.
    const refresh = () => ScrollTrigger.refresh();
    const refreshId = window.setTimeout(refresh, 300);
    window.addEventListener('load', refresh);

    // Respect the user's motion preference: fall back to native scroll, no smoothing.
    if (prefersReduced) {
      return () => {
        window.clearTimeout(refreshId);
        window.removeEventListener('load', refresh);
      };
    }

    // Touch devices scroll on the browser's own thread, so a pin that JavaScript applies lands a
    // frame late and reads as a jump at every mid-page pin start (the features chapters; the
    // landing's single pin starts at the top of the page, where nothing has moved yet — founder,
    // 2026-10-15, iPhone 12 Pro Max). On touch, Lenis therefore drives the scroll itself
    // (`syncTouch`), so the scroll and the pins move in the same JavaScript frame. Measured on the
    // device against GSAP's normalizeScroll: both cured the jump; one scroll engine is simpler.
    // (Lenis 1.x has no `smoothTouch`; touch is native unless `syncTouch` is set.)
    const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      syncTouch: touch,
      touchMultiplier: 2,
    });
    currentLenis = lenis;

    // Canonical Lenis <-> ScrollTrigger wiring (one RAF loop, no desync, no scrub jump):
    lenis.on('scroll', ScrollTrigger.update);          // 1. recompute triggers on the smoothed scroll
    const tick = (time) => lenis.raf(time * 1000);     // gsap.ticker is in seconds -> Lenis wants ms
    gsap.ticker.add(tick);                             // 2. drive Lenis from the single GSAP ticker
    gsap.ticker.lagSmoothing(0);                       // 3. never fast-forward scrubs after a dropped frame

    return () => {
      window.clearTimeout(refreshId);
      window.removeEventListener('load', refresh);
      gsap.ticker.remove(tick);
      if (currentLenis === lenis) currentLenis = null;
      lenis.destroy();
    };
  }, []);
}
