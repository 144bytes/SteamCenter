import type { ReactNode } from "react";

/** No value: "—" in the muted colour, never mono - the same in facts and in table cells. A word in place of a number
 *  (a short phrase) goes the same way. */
export function NoValue({ children = "—" }: { children?: ReactNode }) {
  return <span className="no-value">{children}</span>;
}

/** `num` - a machine value, in mono. An empty value shows as NoValue. */
export function Meta({ label, value, num }: { label: string; value: string | null; num?: boolean }) {
  return (
    <div>
      <div className="meta-label">{label}</div>
      {value
        ? <div className={`meta-value${num ? " mono num" : ""}`} data-tip={value}>{value}</div>
        : <div className="meta-value"><NoValue /></div>}
    </div>
  );
}

/** `big` - the summary at the top of a page. */
export function MetaRow({ big, children }: { big?: boolean; children: ReactNode }) {
  return <div className={`meta-row${big ? " big" : ""}`}>{children}</div>;
}
