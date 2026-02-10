import { RefObject } from "react";
import { gsap, motionAllowed, useGSAP } from "./gsap";

export const useEntranceAnimation = (
  rootRef: RefObject<HTMLElement>,
  selector = ".js-entrance"
) => {
  useGSAP(
    () => {
      if (!motionAllowed() || !rootRef.current) return;
      gsap.fromTo(
        rootRef.current.querySelectorAll(selector),
        { opacity: 0, y: 14, scale: 0.985 },
        { opacity: 1, y: 0, scale: 1, stagger: 0.05, duration: 0.35, ease: "power2.out" }
      );
    },
    { scope: rootRef }
  );
};
