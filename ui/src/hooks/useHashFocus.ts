import { useCallback, useEffect, useRef, useState } from "react";

/** "#/accounts/acc_123" -> "acc_123". */
export function hashFocusId(): string {
  return window.location.hash.replace(/^#\/?/, "").split("/")[1] ?? "";
}

/** The record or tab a link names: the element with this id is scrolled to and lights up for a moment. `prepare` runs
 *  first, so a collapsed card or another tab opens before the scroll. */
export function useHashFocus(prepare?: (id: string) => void) {
  const prepareRef = useRef(prepare);
  prepareRef.current = prepare;

  useEffect(() => {
    let timer = 0;
    let lit: HTMLElement | null = null;
    const go = () => {
      const id = hashFocusId();
      if (!id) return;
      prepareRef.current?.(id);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const el = document.getElementById(id);
        if (!el) return;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
        // One at a time, however fast the links are followed.
        lit?.classList.remove("focus-flash");
        lit = el;
        void el.offsetWidth;            // restart the animation on a re-visit
        el.classList.add("focus-flash");
        timer = window.setTimeout(() => el.classList.remove("focus-flash"), 2200);
      }, 60);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", go);
    };
  }, []);
}

/** Cards of which several may be open; the one a link names opens. */
export function useOpenCards() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  useHashFocus((id) => setOpen((cur) => new Set(cur).add(id)));
  const toggle = useCallback((id: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  return { isOpen: (id: string) => open.has(id), toggle };
}
