import { useEffect, useRef } from "react";

/** Enter in a one-line field of a window presses its main button. */
export function useEnter(submit: () => void) {
  const latest = useRef(submit);
  latest.current = submit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const field = e.target;
      if (e.key !== "Enter" || e.isComposing || e.defaultPrevented) return;
      if (!(field instanceof HTMLInputElement) || field.type === "checkbox" || !field.closest("[role=dialog]")) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
