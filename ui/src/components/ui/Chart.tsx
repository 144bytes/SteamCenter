import type { DataTone } from "./Status";

/** Columns with a caption each, oldest first: without a tone they are grey and the last one the lightest. Values are
 *  zero or more. `label` names the chart for screen readers, ahead of its figures. `mini` - a small one at the end of a
 *  row, without captions. */
export function Bars({ data, label, mini }: {
  mini?: boolean;
  data: { label: string; value: number; tone?: DataTone }[];
  label?: string;
}) {
  const top = Math.max(0, ...data.map((d) => d.value)) || 1;
  const figures = data.map((d) => `${d.label}: ${d.value}`).join(", ");
  return (
    <div className={`chart-bars${mini ? " mini" : ""}`} role="img" aria-label={label ? `${label}. ${figures}` : figures}>
      {data.map((d, i) => (
        <div className="chart-col" key={i} data-tip={`${d.label}: ${d.value}`}>
          <div className="chart-plot">
            <div className={`chart-bar ${d.tone ?? `s${Math.min(data.length - i, 4)}`}`}
                 style={{ height: `${Math.max(0, d.value / top) * 100}%` }} />
          </div>
          {!mini && <div className="chart-label">{d.label}</div>}
        </div>
      ))}
    </div>
  );
}

/** A small line with its area, filling its place's width. Fewer than two points draw nothing. Without `label` a
 *  screen reader hears the first and the last figure. */
export function Spark({ points, tone, label }: { points: number[]; tone?: DataTone; label?: string }) {
  if (points.length < 2) return null;
  const low = Math.min(...points);
  const span = Math.max(...points) - low;
  // A flat series runs through the middle; 2 units of room keep the stroke inside the box.
  const line = points.map((p, i) =>
    `${(i / (points.length - 1)) * 100},${span ? 30 - ((p - low) / span) * 28 : 16}`).join(" ");
  return (
    <svg className={`chart-spark${tone ? ` ${tone}` : ""}`} viewBox="0 0 100 32" preserveAspectRatio="none"
         role="img" aria-label={label ?? `${points[0]} → ${points[points.length - 1]}`}>
      <polygon points={`0,32 ${line} 100,32`} />
      <polyline points={line} />
    </svg>
  );
}
