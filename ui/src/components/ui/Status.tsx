import { useStore } from "../../state/store";
import { STATE_TONE } from "../../state/tones";
import { Tooltip } from "./Tooltip";
import type { State } from "../../api/types";
import type { ReactNode } from "react";

/** What a figure, a chart or a news item means; none - grey, no judgement. */
export type DataTone = "good" | "warn" | "bad";

/** Which state takes which is the app's own (state/tones.ts). */
export type Tone = "ok" | "err" | "warn" | "idle" | "busy" | "connecting";

/** A line of the dot's tooltip. */
export interface StatusNote {
  level: "error" | "warning";
  text: string;
}

/** The dot shows the louder of the state and the notes. */
const LOUDNESS: Record<Tone, number> = { idle: 0, ok: 1, busy: 2, connecting: 3, warn: 3, err: 4 };

/** The dot alone, for a narrow column. */
export function StatusDot({ tone, notes = [] }: { tone: Tone; notes?: StatusNote[] }) {
  const worst: Tone = notes.some((n) => n.level === "error") ? "err" : notes.length ? "warn" : "idle";
  const shown = LOUDNESS[worst] >= LOUDNESS[tone] ? worst : tone;
  if (!notes.length) return <span className={`dot ${shown}`} />;
  return (
    <Tooltip content={notes.map((note, i) => (
      <span className="tip-line" key={i}>
        <span className={`dot ${note.level === "error" ? "err" : "warn"}`} />
        <span>{note.text}</span>
      </span>
    ))}>
      <span className={`dot ${shown}`} />
    </Tooltip>
  );
}

/** A short mark on a record. `tone` colours it; `dot` makes it a status badge: a framed word after a dot of that
 *  colour. `look` - a light or a framed badge without a tone. A tone goes with a word or an icon, never colour alone. */
export function Badge({ tone, dot, look, children }: {
  tone?: DataTone; dot?: boolean; look?: "primary" | "outline"; children: ReactNode;
}) {
  return (
    <span className={["badge", look, tone, dot && "dotted"].filter(Boolean).join(" ")}>
      {dot && <span className="badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** The only way a status is drawn. `label` replaces the state's word ("" - none); `notes` - in the tooltip. */
export function Status({ state, label, tone, notes }: {
  state?: State;
  label?: string;
  tone?: Tone;
  notes?: StatusNote[];
}) {
  const { t } = useStore();
  const text = label ?? (state === undefined ? "" : t(`state.${state}`));
  return (
    <span className="status">
      <StatusDot tone={tone ?? (state === undefined ? "idle" : STATE_TONE[state])} notes={notes} />
      {text && <span className="status-text" data-tip={text}>{text}</span>}
    </span>
  );
}
