import { useAutoSave } from "../../hooks/useAutoSave";
import { useStore } from "../../state/store";
import { SecretField } from "./Controls";
import { useEffect, useRef, useState } from "react";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

/** The unit of a number is part of the caption: "Interval · sec". */
export function Field({ label, unit, hint, children }: {
  label?: string; unit?: string; hint?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="field">
      {label && (
        <span className="field-label">
          {label}
          {unit && <span className="field-label-unit">{unit}</span>}
        </span>
      )}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Two fields side by side: latitude and longitude, API ID and API hash. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="field-row">{children}</div>;
}

/** `mono` - a key, a code, an address. `invalid` - a value that will be refused. `className="pick"` - a picker's width.
 *  `type="password"` - a secret; with `saved` and `reveal` a stored one (see SecretField). */
export function TextInput({ value, onChange, mono, invalid, className, saved, reveal, ...rest }: {
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  invalid?: boolean;
  saved?: boolean;
  reveal?: () => Promise<string>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const { t } = useStore();
  if (rest.type === "password") {
    return <SecretField {...rest} show={t("common.show_secret")} hide={t("common.hide_secret")} className={[mono && "mono", invalid && "invalid", className].filter(Boolean).join(" ")}
      value={value} onChange={onChange} saved={saved} reveal={reveal} />;
  }
  return <input className={["input", mono && "mono", invalid && "invalid", className].filter(Boolean).join(" ")}
                value={value} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function TextArea({ value, onChange, mono, className, ...rest }: {
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  return <textarea className={["input", mono && "mono", className].filter(Boolean).join(" ")} value={value}
                   onChange={(e) => onChange(e.target.value)} {...rest} />;
}

/** Settings opt into debounced saves. Form drafts commit on blur or Enter. A value the app refuses goes back to the
 *  saved one. `decimals` - digits kept after the point (coordinates need six). `null` + `placeholder` - may stay empty. */
export function NumberInput<V extends number | null = number>({ value, onCommit, min, max, decimals = 0, wide,
                                                               placeholder, disabled, title, autoSave = false, onInvalidChange }: {
  onInvalidChange?: (invalid: boolean) => void;
  autoSave?: boolean;
  value: V;
  onCommit: (value: V) => Promise<unknown> | unknown;
  min?: number;
  max?: number;
  decimals?: number;
  /** Room for a coordinate: "-122.419416". */
  wide?: boolean;
  /** Giving it is what lets the box be emptied. */
  placeholder?: string;
  disabled?: boolean;
  title?: string;
}) {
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
           placeholder={placeholder} disabled={disabled} title={title} aria-label={title}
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

export function Select<V extends string>({ value, onChange, options, disabled, title }: {
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string }[];
  disabled?: boolean;
  title?: string;
}) {
  return (
    <select className="select pick" value={value}
            disabled={disabled} title={title}
            onChange={(e) => onChange(e.target.value as V)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Switch({ checked, onChange, label, disabled, busy, title }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
  /** A command is on its way (a socket being switched): the thumb pulses until the answer. */
  busy?: boolean;
  /** Without a label: the tooltip and the screen readers' name. */
  title?: string;
}) {
  return (
    // A switch in a card's head or a clickable row changes the setting, not what the row opens.
    <label className={`switch${busy ? " busy" : ""}`} title={title} aria-busy={busy || undefined}
           onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-label={label ? undefined : title}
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
    <input ref={ref} type="checkbox" className="check" checked={checked} disabled={disabled} title={title}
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
