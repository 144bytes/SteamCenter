import { useEffect, useRef, useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ActionButton } from "./Button";
import { Tooltip } from "./Tooltip";
import { Tabs } from "./Tabs";
import { ICON } from "./icons";
import { errorMsg } from "../../api/ipc";
import { useStore } from "../../state/store";

export function IconButton({ label, hint, destructive, icon: Icon, onClick, disabled }: {
  label: string; hint?: string; destructive?: boolean; icon: LucideIcon; onClick: () => void; disabled?: boolean;
}) {
  return <Tooltip interactive content={hint ?? label}>
    <ActionButton quiet variant="icon" className={destructive ? "destructive" : undefined} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon {...ICON} />
    </ActionButton>
  </Tooltip>;
}

/** `saved` - a value is stored but never sent with the page: the box shows dots and the eye asks `reveal` for it.
 *  A revealed value is not a draft: looking at it never submits a replacement. */
export function SecretField({ label, show, hide, value, onChange, saved = false, reveal, placeholder, className = "w-wide", ...input }: {
  label?: string; show: string; hide: string; value: string; onChange: (v: string) => void;
  saved?: boolean; reveal?: () => Promise<string>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const { notify, t } = useStore();
  const request = useRef(0);
  const [visible, setVisible] = useState(false);
  const [secret, setSecret] = useState("");
  const canReveal = saved && !!reveal;
  const mask = () => { request.current++; setVisible(false); setSecret(""); };
  useEffect(() => { mask(); }, [value, saved, input.disabled]);
  useEffect(() => {
    window.addEventListener("blur", mask);
    document.addEventListener("visibilitychange", mask);
    return () => {
      request.current++;
      window.removeEventListener("blur", mask);
      document.removeEventListener("visibilitychange", mask);
    };
  }, []);

  async function toggle() {
    if (visible) return mask();
    if (value || !canReveal) return setVisible(true);
    const id = ++request.current;
    try {
      const result = await reveal();
      if (request.current === id && document.hasFocus() && result) {
        setSecret(result);
        setVisible(true);
      }
    } catch (e) { notify(t.msg(errorMsg(e)), "err"); }
  }

  return <div className={["secret-field", className].filter(Boolean).join(" ")}>
    <input autoComplete="new-password" aria-label={label} spellCheck={false} {...input} className="input"
           type={visible ? "text" : "password"} value={secret || value} placeholder={canReveal ? "••••••••" : placeholder}
           onChange={e => { mask(); onChange(e.target.value); }} />
    <IconButton disabled={input.disabled || (!value && !canReveal)} icon={visible ? EyeOff : Eye} label={visible ? hide : show}
                onClick={() => void toggle()} />
  </div>;
}

export function SettingsLayout<K extends string>({ items, value, onChange, children }: {
  items: { key: K; label: string }[]; value: K; onChange: (key: K) => void; children: ReactNode;
}) {
  return <div className="settings-layout">
    <Tabs items={items} value={value} onChange={onChange} />
    <div className="stack" role="tabpanel">{children}</div>
  </div>;
}
