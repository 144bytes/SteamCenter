import type { ReactNode } from "react";

/** Buttons joined into one: a main command and the chevron beside it (`RowMenu framed`), in the outline look. */
export function ButtonGroup({ children }: { children: ReactNode }) {
  return <div className="ab-group" role="group">{children}</div>;
}
