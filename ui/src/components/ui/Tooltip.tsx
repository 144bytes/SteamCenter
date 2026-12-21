import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";

/** Centres the bubble over `box`, or hangs it below when there is no room, keeping it inside the window. */
function placeBubble(el: HTMLElement, box: { x: number; top: number; bottom: number }) {
  const margin = 10;
  el.style.left = `${box.x}px`;
  el.style.transform = "translate(-50%, -100%)";
  el.style.top = `${box.top - 8}px`;

  let own = el.getBoundingClientRect();
  let vertical = "-100%";
  if (own.top < margin) {
    vertical = "0";
    el.style.transform = "translate(-50%, 0)";
    el.style.top = `${box.bottom + 8}px`;
    own = el.getBoundingClientRect();
  }
  let shift = 0;
  if (own.right > window.innerWidth - margin) shift = window.innerWidth - margin - own.right;
  if (own.left + shift < margin) shift = margin - own.left;
  if (shift) el.style.transform = `translate(calc(-50% + ${shift}px), ${vertical})`;
}

const HINT_DELAY = 400;

/** The tooltip of any element with `data-tip` (the system `title` is not used). A tip that only repeats the element's
 *  own words shows when those words are cut off. */
function installHints() {
  let anchor: Element | null = null;
  let bubble: HTMLElement | null = null;
  let waiting: number | undefined;
  const hide = () => {
    window.clearTimeout(waiting);
    bubble?.remove();
    bubble = null;
    anchor = null;
  };
  const show = () => {
    const el = anchor;
    const text = el?.getAttribute("data-tip");
    if (!el || !text || !el.isConnected) return;
    if (el.textContent?.trim() === text.trim()
        && ![el, ...el.querySelectorAll("*")].some((x) => x.scrollWidth > x.clientWidth)) return;
    bubble = document.createElement("span");
    bubble.className = "tip-body hint";
    bubble.setAttribute("role", "tooltip");
    bubble.textContent = text;
    document.body.append(bubble);
    const box = el.getBoundingClientRect();
    placeBubble(bubble, { x: box.left + box.width / 2, top: box.top, bottom: box.bottom });
  };
  const over = (e: Event) => {
    const next = (e.target as Element).closest?.("[data-tip]") ?? null;
    if (next === anchor) return;
    hide();
    anchor = next;
    if (next) waiting = window.setTimeout(show, HINT_DELAY);
  };
  document.addEventListener("pointerover", over);
  document.addEventListener("focusin", (e) => { if ((e.target as Element).matches(":focus-visible")) over(e); });
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", hide, true);
  document.addEventListener("scroll", hide, true);
  document.documentElement.addEventListener("pointerleave", hide);
}

installHints();

/** Rendered into <body>, so nothing clips it. */
export function Tooltip({ children, content, interactive }: { children: ReactNode; content: ReactNode; interactive?: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ x: 0, top: 0, bottom: 0 });
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  // Opening waits as long as a `data-tip` does; closing waits so the pointer can cross to the bubble: a long error is
  // worth copying.
  const timer = useRef<number | undefined>(undefined);

  const show = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), HINT_DELAY);
  }, []);
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 160);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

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
    if (bubble.current) placeBubble(bubble.current, at);
  }, [at, open, content]);

  return (
    <span ref={anchor} className="tip" tabIndex={interactive ? undefined : 0} onKeyDown={(e) => { if (e.key === "Escape") close(); }} onClick={close}
          onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open && createPortal(
        // Its events would reach the elements around the anchor: a click in the text must not open a card or close this.
        <span className="tip-body" role="tooltip" ref={bubble} onMouseEnter={show} onMouseLeave={hide}
              onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          {content}
        </span>,
        document.body)}
    </span>
  );
}
