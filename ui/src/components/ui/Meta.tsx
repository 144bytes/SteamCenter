import type { ReactNode } from "react";

/** `num` - a machine value, in mono. */
export function Meta({ label, value, num }: { label: string; value: string; num?: boolean }) {
  return (
    <div>
      <div className="meta-label">{label}</div>
      <div className={`meta-value${num ? " mono num" : ""}`} title={value}>{value}</div>
    </div>
  );
}

/** `big` - the summary at the top of a page. */
export function MetaRow({ big, children }: { big?: boolean; children: ReactNode }) {
  return <div className={`meta-row${big ? " big" : ""}`}>{children}</div>;
}
