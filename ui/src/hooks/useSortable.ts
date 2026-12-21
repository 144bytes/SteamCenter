import { useEffect, useLayoutEffect, useRef, useState } from "react";

const SLIDE_MS = 180;

/** Sliding into place is decorative: off when motion is reduced. The dragged item still follows the pointer. */
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Slide `el` from `fromY` (px from its place) to its place; no inline styles are left afterwards. */
function slideHome(el: HTMLElement, fromY: number) {
  if (reduceMotion()) {
    el.style.transition = "";
    el.style.transform = "";
    return;
  }
  el.style.transition = "none";
  el.style.transform = `translateY(${fromY}px)`;
  el.getBoundingClientRect();
  el.style.transition = `transform ${SLIDE_MS}ms linear`;
  el.style.transform = "";
  window.setTimeout(() => {
    if (!el.style.transform) el.style.transition = "";
  }, SLIDE_MS);
}

/** The nearest ancestor with something to scroll: scrolling a table's frame while a row was dragged in it carried the
 *  rows out of sight. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** A list reordered by dragging. The new order is shown until `onDrop` settles. Buttons and fields inside items don't
 *  start a drag; the click that ends one doesn't reach the item. `.sortable-list` is positioned, so <tbody> rows
 *  measure from it. */
export function useSortable(ids: string[], onDrop: (ids: string[]) => Promise<unknown>) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const listRef = useRef<HTMLElement | null>(null);
  const items = useRef(new Map<string, HTMLElement>());
  const drag = useRef<{
    id: string; grab: number; y: number; order: string[]; moved: boolean; tops: Map<string, number>;
  } | null>(null);
  const swallowClick = useRef(false);
  /** Saves not yet settled: the new order stays on screen until the last of them is. */
  const saves = useRef(0);
  /** Ends the drag in progress. */
  const release = useRef<() => void>(() => {});
  useEffect(() => () => release.current(), []);

  // The dragged item stands where the pointer holds it: offset from its place in the layout.
  const follow = () => {
    const d = drag.current;
    const list = listRef.current;
    const el = d && items.current.get(d.id);
    if (!d || !d.moved || !list || !el) return;
    // Kept inside the list: past its ends there is no place to drop it, and a table's frame would grow a scrollbar.
    const box = list.getBoundingClientRect();
    const y = Math.max(0, Math.min(d.y - box.top - d.grab, box.height - el.offsetHeight));
    el.style.transform = `translateY(${y - el.offsetTop}px)`;
  };

  // After a reorder the others jump to their new places; start each from where it was and slide it in.
  useLayoutEffect(() => {
    const d = drag.current;
    if (!d) return;
    for (const [id, top] of d.tops) {
      const el = items.current.get(id);
      const delta = el ? top - el.offsetTop : 0;
      if (el && delta) slideHome(el, delta);
    }
    follow();
  }, [order]);

  const onPointerDown = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
    const el = items.current.get(id);
    const list = listRef.current;
    // A new press while a drag is on: its release was lost (remote desktop, another window took the pointer).
    release.current();
    if (e.button !== 0 || !el || !list || (e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    if ((e.target as HTMLElement).closest(".sortable-list") !== list) return;
    const startY = e.clientY;
    const scroller = scrollParent(list);
    drag.current = {
      id, grab: e.clientY - el.getBoundingClientRect().top, y: e.clientY,
      order: [...(order ?? ids)], moved: false, tops: new Map(),
    };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!(ev.buttons & 1)) {
        up();
        return;
      }
      d.y = ev.clientY;
      if (!d.moved) {
        if (Math.abs(ev.clientY - startY) < 5) return;
        d.moved = true;
        el.style.transition = "none";
        setDragging(d.id);
      }
      // Holding the button selects text from the very press; a drag must not leave a selection behind.
      window.getSelection()?.removeAllRanges();
      // Near the top or bottom edge of the page: scroll it.
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (ev.clientY < r.top + 40) scroller.scrollTop -= 12;
        else if (ev.clientY > r.bottom - 40) scroller.scrollTop += 12;
      }
      // The new place: how many of the others have their middle above the dragged item's middle.
      const center = ev.clientY - list.getBoundingClientRect().top - d.grab + el.offsetHeight / 2;
      const others = d.order.filter((x) => x !== d.id);
      const index = others.filter((x) => {
        const o = items.current.get(x);
        return o !== undefined && o.offsetTop + o.offsetHeight / 2 < center;
      }).length;
      const next = [...others.slice(0, index), d.id, ...others.slice(index)];
      if (next.join() === d.order.join()) {
        follow();
        return;
      }
      d.tops = new Map(others.map((x) => [x, items.current.get(x)?.offsetTop ?? 0]));
      d.order = next;
      setOrder(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
      release.current = () => {};
      const d = drag.current;
      drag.current = null;
      if (!d?.moved) {
        if (!saves.current) setOrder(null);
        return;
      }
      // The dragged item settles into its place; the click that follows pointerup must not toggle it.
      const m = /translateY\((-?[\d.]+)px\)/.exec(el.style.transform);
      slideHome(el, m ? Number(m[1]) : 0);
      setDragging(null);
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 0);
      // Back where it was: nothing to save, unless an earlier order is still being saved over it.
      if (!saves.current && d.order.join() === ids.join()) {
        setOrder(null);
        return;
      }
      saves.current++;
      void onDrop(d.order).finally(() => {
        if (!--saves.current && !drag.current) setOrder(null);
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    release.current = up;
  };

  return {
    order: order ?? ids,
    listProps: { ref: (el: HTMLElement | null) => { listRef.current = el; }, className: `sortable-list${dragging ? " is-dragging" : ""}` },
    itemProps: (id: string) => ({
      ref: (el: HTMLElement | null) => {
        if (el) items.current.set(id, el);
        else items.current.delete(id);
      },
      className: `sortable${dragging === id ? " dragging" : ""}`,
      onPointerDown: onPointerDown(id),
      onClickCapture: (e: React.MouseEvent) => {
        if (swallowClick.current) e.stopPropagation();
      },
    }),
  };
}
