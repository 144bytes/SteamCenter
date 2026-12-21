import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";

/** Rendered into <body>, so nothing clips it. */
export function Tooltip({ children, content, interactive }: { children: ReactNode; content: ReactNode; interactive?: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ x: 0, top: 0, bottom: 0 });
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  // Closing waits so the pointer can cross to the bubble: a long error is worth copying.
  const closing = useRef<number | undefined>(undefined);

  const show = useCallback(() => {
    window.clearTimeout(closing.current);
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(closing.current);
    closing.current = window.setTimeout(() => setOpen(false), 160);
  }, []);
  useEffect(() => () => window.clearTimeout(closing.current), []);

  const place = useCallback(() => {
    const el = anchor.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    setAt({ x: box.left + box.width / 2, top: box.top, bottom: box.bottom });
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return;
    const margin = 10;
    el.style.left = `${at.x}px`;
    el.style.transform = "translate(-50%, -100%)";
    el.style.top = `${at.top - 8}px`;

    let box = el.getBoundingClientRect();
    let vertical = "-100%";
    if (box.top < margin) {            // no room above: hang it below
      vertical = "0";
      el.style.transform = "translate(-50%, 0)";
      el.style.top = `${at.bottom + 8}px`;
      box = el.getBoundingClientRect();
    }
    let shift = 0;
    if (box.right > window.innerWidth - margin) shift = window.innerWidth - margin - box.right;
    if (box.left + shift < margin) shift = margin - box.left;
    if (shift) el.style.transform = `translate(calc(-50% + ${shift}px), ${vertical})`;
  }, [at, open, content]);

  return (
    <span ref={anchor} className="tip" tabIndex={interactive ? undefined : 0} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} onClick={() => setOpen(false)}
          onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open && createPortal(
        <span className="tip-body" ref={bubble} onMouseEnter={show} onMouseLeave={hide}>
          {content}
        </span>,
        document.body)}
    </span>
  );
}
