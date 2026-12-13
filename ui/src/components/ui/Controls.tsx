import { useEffect, useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ActionButton } from "./Button";
import { Tooltip } from "./Tooltip";
import { Tabs } from "./Tabs";
import { ICON } from "./icons";

export function IconButton({ label, hint, destructive, icon: Icon, onClick, disabled }: {
  label: string; hint?: string; destructive?: boolean; icon: LucideIcon; onClick: () => void; disabled?: boolean;
}) {
  return <Tooltip interactive content={hint ?? label}>
    <ActionButton quiet variant="icon" className={destructive ? "destructive" : undefined} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon {...ICON} />
    </ActionButton>
  </Tooltip>;
}

export function SecretField({ label, show, hide, value, onChange, className = "w-wide", ...input }: {
  label?: string; show: string; hide: string; value: string; onChange: (v: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [visible, setVisible] = useState(false);
  useEffect(() => { if (!value || input.disabled) setVisible(false); }, [value, input.disabled]);
  useEffect(() => {
    const mask = () => setVisible(false);
    window.addEventListener("blur", mask);
    document.addEventListener("visibilitychange", mask);
    return () => {
      window.removeEventListener("blur", mask);
      document.removeEventListener("visibilitychange", mask);
    };
  }, []);
  return <div className={["secret-field", className].filter(Boolean).join(" ")}>
    <input autoComplete="new-password" aria-label={label} {...input} className="input" type={visible ? "text" : "password"}
           value={value} onChange={e => { setVisible(false); onChange(e.target.value); }} />
    <IconButton disabled={input.disabled || !value} icon={visible ? EyeOff : Eye} label={visible ? hide : show} onClick={() => setVisible(!visible)} />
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
