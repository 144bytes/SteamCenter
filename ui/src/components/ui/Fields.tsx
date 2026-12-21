import { useAutoSave } from "../../hooks/useAutoSave";
import { useStore } from "../../state/store";
import { SecretField } from "./Controls";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, KeyboardEvent } from "react";
import { Check as Tick } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ICON } from "./icons";

/** The caption of the Field around a control, so the control is named by it. */
const FieldName = createContext<string | undefined>(undefined);

/** The unit of a number is part of the caption: "Interval · sec". A click on the caption goes to the field. */
export function Field({ label, unit, hint, children }: {
  label?: string; unit?: string; hint?: ReactNode; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      {label && (
        <span className="field-label" id={id}
              onClick={(e) => e.currentTarget.parentElement?.querySelector<HTMLElement>("input,textarea,.select")?.focus()}>
          {label}
          {unit && <span className="field-label-unit">{unit}</span>}
        </span>
      )}
      <FieldName.Provider value={label ? id : undefined}>{children}</FieldName.Provider>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Two fields side by side. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="field-row">{children}</div>;
}

/** A decorative icon inside the field's right end. The wrapper is always there once an icon is given, so the input
 *  keeps its focus. */
function withIcon(control: ReactNode, Icon: LucideIcon | undefined) {
  return Icon ? <span className="input-wrap">{control}<Icon {...ICON} /></span> : control;
}

/** A field may go without a label: then `placeholder` says what to type and `aria-label` names it.
 *  `icon` - inside the right end (not on a secret). `mono` - a key, a code, an address. `invalid` - a value that will be refused. `className="pick"` - a picker's width.
 *  `type="password"` - a secret; with `saved` and `reveal` a stored one (see SecretField). */
export function TextInput({ value, onChange, mono, invalid, className, saved, reveal, icon, ...rest }: {
  icon?: LucideIcon;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  invalid?: boolean;
  saved?: boolean;
  reveal?: () => Promise<string>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const { t } = useStore();
  const field = useContext(FieldName);
  const named = rest["aria-label"] ? undefined : field;
  if (rest.type === "password") {
    return <SecretField aria-labelledby={named} {...rest} show={t("common.show_secret")} hide={t("common.hide_secret")} className={[mono && "mono", invalid && "invalid", className].filter(Boolean).join(" ")}
      value={value} onChange={onChange} saved={saved} reveal={reveal} />;
  }
  return withIcon(<input className={["input", mono && "mono", invalid && "invalid", className].filter(Boolean).join(" ")}
                         value={value} onChange={(e) => onChange(e.target.value)} aria-labelledby={named} {...rest} />, icon);
}

export function TextArea({ value, onChange, mono, className, icon, ...rest }: {
  icon?: LucideIcon;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  const field = useContext(FieldName);
  return withIcon(<textarea className={["input", mono && "mono", className].filter(Boolean).join(" ")} value={value}
                            onChange={(e) => onChange(e.target.value)}
                            aria-labelledby={rest["aria-label"] ? undefined : field} {...rest} />, icon);
}

/** Settings opt into debounced saves. Form drafts commit on blur or Enter. A value the app refuses goes back to the
 *  saved one. `decimals` - digits kept after the point. `null` + `placeholder` - may stay empty. */
export function NumberInput<V extends number | null = number>({ value, onCommit, min, max, decimals = 0, wide,
                                                               placeholder, disabled, title, autoSave = false, onInvalidChange }: {
  onInvalidChange?: (invalid: boolean) => void;
  autoSave?: boolean;
  value: V;
  onCommit: (value: V) => Promise<unknown> | unknown;
  min?: number;
  max?: number;
  decimals?: number;
  /** Room for a long number. */
  wide?: boolean;
  /** Giving it is what lets the box be emptied. */
  placeholder?: string;
  disabled?: boolean;
  title?: string;
}) {
  const field = useContext(FieldName);
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  const editing = useRef(false);
  // Bumped when a save settles: a refused value goes back to the saved one even when that did not change.
  const [settled, setSettled] = useState(0);
  // The saved value changed elsewhere: show it, unless it is being typed over.
  useEffect(() => { if (!editing.current) setText(shown); }, [shown, settled]);

  const pending = useRef<V>();
  const schedule = useAutoSave<V>(save);
  function save(next: V) {
    if (pending.current === next) return;
    pending.current = next;
    void Promise.resolve(onCommit(next)).catch(() => undefined).finally(() => {
      if (pending.current === next) pending.current = undefined;
      setSettled((n) => n + 1);
    });
  }

  function parseDraft(draft: string) {
    const raw = draft.trim().replace(",", ".");
    const n = Number(raw);
    const valid = /^-?\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(n)
      && (raw.split(".")[1]?.length ?? 0) <= decimals
      && (min === undefined || n >= min) && (max === undefined || n <= max);
    return valid ? n : undefined;
  }

  function edit(draft: string) {
    editing.current = true;
    setText(draft);
    if (!autoSave) return;
    const n = parseDraft(draft);
    onInvalidChange?.(n === undefined);
    schedule(n !== undefined && n !== (pending.current ?? value) ? n as V : undefined);
  }

  function commit() {
    schedule(undefined);
    editing.current = false;
    const typed = text.trim();
    if (autoSave) {
      onInvalidChange?.(false);
      const n = parseDraft(typed);
      if (n === undefined) {
        setText(shown);
        return;
      }
      setText(String(n));
      if (n !== (pending.current ?? value)) save(n as V);
      return;
    }
    const parsed = Number(typed.replace(",", "."));
    if (typed === "" || !Number.isFinite(parsed)) {
      if (typed === "" && placeholder !== undefined && value !== null) save(null as V);
      else setText(shown);
      return;
    }
    const factor = 10 ** decimals;
    let next = Math.round(parsed * factor) / factor;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    setText(String(next));
    if (next !== (pending.current ?? value)) save(next as V);
  }

  return (
    <input className={`input num${wide ? " wide" : ""}`} inputMode={decimals ? "decimal" : "numeric"} value={text}
           placeholder={placeholder} disabled={disabled} aria-label={title}
           aria-labelledby={title ? undefined : field}
           aria-invalid={autoSave ? parseDraft(text) === undefined : undefined}
           onChange={(e) => edit(e.target.value)} onBlur={commit}
           onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

/** With `placeholders` the boxes may stay empty. */
export function RangeInput<V extends number | null = number>({ min, max, onChange, limit, placeholders, autoSave }: {
  autoSave?: boolean;
  min: V;
  max: V;
  onChange: (min: V, max: V) => unknown;
  limit?: number;
  /** The range used when nothing is typed. */
  placeholders?: [string, string];
}) {
  return (
    <span className="range">
      <NumberInput autoSave={autoSave} value={min} min={0} max={limit} placeholder={placeholders?.[0]}
                   onCommit={(v) => onChange(v, max)} />
      <span className="range-sep">—</span>
      <NumberInput autoSave={autoSave} value={max} min={0} max={limit} placeholder={placeholders?.[1]}
                   onCommit={(v) => onChange(min, v)} />
    </span>
  );
}

/** The app's own drop-down list, drawn like the "…" menu; the system list is never used. `title` names a list that
 *  stands without a caption, for screen readers only. */
export function Select<V extends string>({ value, onChange, options, disabled, title }: {
  value: V;
  onChange: (v: V) => void;
  options: { value: V; label: string }[];
  disabled?: boolean;
  title?: string;
}) {
  const field = useContext(FieldName);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const chosen = options.findIndex((o) => o.value === value);

  const show = () => { setActive(Math.max(0, chosen)); setOpen(true); };
  const pick = (index: number) => {
    setOpen(false);
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  };

  // Under the field, or over it when there is more room there; never past the window's edges.
  useLayoutEffect(() => {
    const menu = list.current;
    if (!open || !menu || !button.current) return;
    const box = button.current.getBoundingClientRect();
    menu.style.minWidth = `${box.width}px`;
    menu.style.maxHeight = "";
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up = menu.offsetHeight > below && above > below;
    menu.style.maxHeight = `${up ? above : below}px`;
    menu.style.transformOrigin = up ? "bottom left" : "top left";
    menu.style.top = `${up ? box.top - 4 - menu.offsetHeight : box.bottom + 4}px`;
    menu.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  }, [open, options.length]);

  useEffect(() => {
    if (open) list.current?.querySelectorAll("[role=option]")[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      const to = e.target as Node;
      if (!list.current?.contains(to) && !button.current?.contains(to)) setOpen(false);
    };
    const hide = () => setOpen(false);
    window.addEventListener("mousedown", away);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    const letter = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
    const searching = Date.now() - typed.current.at < 700;
    if (letter && (e.key !== " " || searching)) {
      // Typed letters go to the next choice that starts with them.
      typed.current = { text: (searching ? typed.current.text : "") + e.key.toLocaleLowerCase(), at: Date.now() };
      const text = typed.current.text;
      const from = (open ? active : chosen) + (text.length === 1 ? 1 : 0);
      const found = options.map((_, i) => (Math.max(0, from) + i) % options.length)
        .find((i) => options[i].label.toLocaleLowerCase().startsWith(text));
      if (found !== undefined) {
        if (open) setActive(found);
        else pick(found);
      }
    } else if (!open) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      show();
    } else if (e.key === "ArrowDown") setActive(Math.min(last, active + 1));
    else if (e.key === "ArrowUp") setActive(Math.max(0, active - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Enter" || e.key === " ") pick(active);
    else if (e.key === "Escape") setOpen(false);
    else {
      if (e.key === "Tab") setOpen(false);
      return;
    }
    // Also keeps Esc from closing the window around the list.
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <button ref={button} type="button" role="combobox" className="select pick" value={value} disabled={disabled}
              aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
              aria-activedescendant={open ? `${id}-${active}` : undefined}
              aria-label={field ? undefined : title} aria-labelledby={field}
              onClick={(e) => { e.stopPropagation(); if (open) setOpen(false); else show(); }}
              onKeyDown={onKeyDown} onBlur={() => setOpen(false)}>
        <span className="select-value">{options[chosen]?.label}</span>
      </button>
      {open && createPortal(
        // A press on the list leaves the focus on the field, which reads the keys.
        <div ref={list} id={id} className="menu select-menu" role="listbox" aria-label={title}
             onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
          {options.map((o, i) => (
            <button key={o.value} id={`${id}-${i}`} type="button" role="option" tabIndex={-1} data-value={o.value}
                    aria-selected={i === chosen} className={`menu-item${i === active ? " active" : ""}`}
                    onPointerMove={() => setActive(i)} onClick={() => { pick(i); button.current?.focus(); }}>
              <span className="select-value">{o.label}</span>
              {i === chosen && <Tick {...ICON} />}
            </button>
          ))}
        </div>,
        document.body)}
    </>
  );
}

export function Switch({ checked, onChange, label, disabled, busy, title, name }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
  /** A command is on its way: the thumb pulses until the answer. */
  busy?: boolean;
  /** Without a label: the tooltip and the screen readers' name. */
  title?: string;
  /** The screen readers' name of a switch whose words stand beside it: no tooltip. */
  name?: string;
}) {
  return (
    // A switch in a card's head or a clickable row changes the setting, not what the row opens.
    <label className={`switch${busy ? " busy" : ""}`} data-tip={title} aria-busy={busy || undefined}
           onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-label={label ? undefined : name ?? title}
             onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track"><span className="switch-thumb" /></span>
      {label && <span>{label}</span>}
    </label>
  );
}

/** `mixed` - some of the rows are ticked. */
export function Check({ checked, mixed, onChange, disabled, title }: {
  checked: boolean;
  mixed?: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  title?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!mixed;
  }, [mixed]);
  return (
    <input ref={ref} type="checkbox" className="check" checked={checked} disabled={disabled} data-tip={title}
           aria-label={title} onChange={(e) => onChange(e.target.checked)} />
  );
}

/** A refusal that appears in a scrolling window is scrolled into sight. */
export function FormError({ message }: { message: string | null | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (message) el?.scrollIntoView({ block: "nearest" });
  }, [message]);
  return message ? <div className="form-error" ref={ref}>{message}</div> : null;
}
