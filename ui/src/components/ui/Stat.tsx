import type { ReactNode } from "react";
import type { DataTone } from "./Status";

/** Tiles side by side inside a card, as many in a row as fit. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="tiles">{children}</div>;
}

/** One tile: a short label, the value, a quiet line. `tone` colours the value. */
export function Stat({ label, value, caption, tone }: {
  label: string; value: ReactNode; caption?: ReactNode; tone?: DataTone;
}) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className={`tile-value${tone ? ` ${tone}` : ""}`}>{value}</div>
      {caption && <div className="tile-caption">{caption}</div>}
    </div>
  );
}
