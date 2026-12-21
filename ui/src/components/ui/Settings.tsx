import type { ReactNode } from "react";
import { NumberInput, Switch } from "./Fields";

export function SettingsGroup({ title, status, children }: { title?: string; status?: ReactNode; children: ReactNode }) {
  return (
    <div className="settings-group">
      {status ? <div className="settings-heading"><p className="settings-group-title">{title}</p>{status}</div>
        : title && <p className="settings-group-title">{title}</p>}
      {children}
    </div>
  );
}

/** The unit is part of the words, so every control ends on the same line. `badge` - a short state beside the name;
 *  `block` - a wide control under the words. */
export function SettingRow({ label, unit, badge, hint, block, children }: {
  label: string; unit?: string; badge?: ReactNode; hint?: ReactNode; block?: boolean; children: ReactNode;
}) {
  return (
    <div className={`setting-row${block ? " block" : ""}`}>
      <div>
        <div className="setting-label">
          {label}
          {unit && <span className="setting-label-unit">{unit}</span>}
          {badge}
        </div>
        {hint && <div className="setting-hint">{hint}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function NumberRow({ label, unit, hint, off, value, min = 0, max, decimals, wide, onCommit }: {
  label: string; unit?: string; hint?: ReactNode; off?: string;
  value: number; min?: number; max?: number; decimals?: number; wide?: boolean;
  onCommit: (value: number) => Promise<unknown> | unknown;
}) {
  return (
    <SettingRow label={label} unit={unit} hint={value === 0 && off ? off : hint}>
      <NumberInput autoSave value={value} min={min} max={max} decimals={decimals} wide={wide} onCommit={onCommit} title={unit ? `${label} · ${unit}` : label} />
    </SettingRow>
  );
}

export function SwitchRow({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <SettingRow label={label} hint={hint}>
      <Switch checked={checked} onChange={onChange} disabled={disabled} title={label} />
    </SettingRow>
  );
}
