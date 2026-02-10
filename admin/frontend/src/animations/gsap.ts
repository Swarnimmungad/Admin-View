import { useLayoutEffect, useRef } from "react";
import type { DependencyList } from "react";
import gsap from "gsap";

export const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const useGsapReveal = (deps: DependencyList = []) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ref.current,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, ease: "power2.out" }
      );
    }, ref);
    return () => ctx.revert();
  }, deps);

  return ref;
};

export const animateStaggerIn = (selector: string, root: Element) => {
  if (prefersReducedMotion()) return;
  gsap.fromTo(
    root.querySelectorAll(selector),
    { y: 12, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.35,
      stagger: 0.06,
      ease: "power2.out",
    }
  );
};
