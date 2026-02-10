import { RefObject } from "react";
import { gsap, motionAllowed, useGSAP } from "./gsap";

export const useHoverLift = (ref: RefObject<HTMLElement>) => {
  useGSAP(
    () => {
      if (!motionAllowed() || !ref.current) return;
      const el = ref.current;
      const onEnter = () => gsap.to(el, { y: -3, boxShadow: "var(--su-shadow-lg)", duration: 0.2, ease: "power2.out" });
      const onLeave = () => gsap.to(el, { y: 0, boxShadow: "var(--su-shadow-sm)", duration: 0.2, ease: "power2.out" });
      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("mouseleave", onLeave);
      return () => {
        el.removeEventListener("mouseenter", onEnter);
        el.removeEventListener("mouseleave", onLeave);
      };
    },
    { scope: ref }
  );
};
