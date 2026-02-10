import { RefObject } from "react";
import { useLocation } from "react-router-dom";
import { gsap, motionAllowed, useGSAP } from "./gsap";

export const useRouteTransition = (ref: RefObject<HTMLElement>) => {
  const location = useLocation();

  useGSAP(
    () => {
      if (!motionAllowed() || !ref.current) return;
      gsap.fromTo(ref.current, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.28, ease: "power2.out" });
    },
    { dependencies: [location.pathname], scope: ref }
  );
};
