import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { Ellipsis } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Tooltip } from "./Tooltip";
import { ActionButton } from "./Button";
import { ICON } from "./icons";

/** "…" with a row's secondary actions. The list floats above the page (a table or a card would clip it); a click
 *  outside, a scroll or a resize closes it. */
export function RowMenu<K extends string>({ label, items, onPick }: {
  label: string;
  items: { key: K; label: string; icon?: LucideIcon; danger?: boolean; disabled?: boolean }[];
  onPick: (key: K) => void;
}) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!at) return;
    const menu = ref.current?.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const h = menu.offsetHeight;
    if (at.top + h > window.innerHeight - 8) {
      menu.style.top = Math.max(8, ref.current!.getBoundingClientRect().top - h - 4) + "px";
    }
    menu.style.right = Math.max(8, Math.min(at.right, window.innerWidth - menu.offsetWidth - 8)) + "px";
    menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setAt(null); };
    const hide = () => setAt(null);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { hide(); ref.current?.querySelector("button")?.focus(); }
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("mousedown", close);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [at]);
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    // The row may open something on a click: the menu's own clicks stay with it.
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setAt(at ? null : { top: r.bottom + 4, right: window.innerWidth - r.right });
  };
  return (
    <div className="row-menu" ref={ref} onClick={(e) => e.stopPropagation()}>
      <Tooltip interactive content={label}>
      <ActionButton variant="icon" size="sm" quiet aria-expanded={!!at} aria-label={label} onClick={toggle}>
        <Ellipsis {...ICON} />
      </ActionButton>
      </Tooltip>
      {at && (
        <div className="menu" style={{ top: at.top, right: at.right }}>
          {items.map((i) => (
            <button key={i.key} type="button" className={`menu-item${i.danger ? " danger" : ""}`} disabled={i.disabled}
                    onClick={() => { setAt(null); onPick(i.key); }}>
              {i.icon && <i.icon {...ICON} />}
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
