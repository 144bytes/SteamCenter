import type { ReactNode } from "react";

/** `tone` - a warning or an error; without it, a plain note. */
export function Notice({ tone, children, sub, actions }: {
  tone?: "warn" | "err";
  children: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={`notice${tone ? ` ${tone}` : ""}`} role={tone === "err" ? "alert" : undefined}>
      <div className="notice-text">
        {children}
        {sub && <span className="notice-sub">{sub}</span>}
      </div>
      {actions && <div className="notice-actions">{actions}</div>}
    </div>
  );
}
