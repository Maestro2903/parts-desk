import { useAutoAnimate } from "@formkit/auto-animate/react";

/** For a list. Rows slide to their new place when one arrives, leaves or moves up. */
export const useRows = <T extends HTMLElement = HTMLUListElement>() =>
  useAutoAnimate<T>({ duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" })[0];
