import type { ReactNode } from "react";

/** `sub` - one quiet line under the title (a card's description). */
export function SectionHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="section-head">
      {sub
        ? <div className="section-words"><p className="section-title">{title}</p><p className="section-sub">{sub}</p></div>
        : <p className="section-title">{title}</p>}
      {action}
    </div>
  );
}

export function PageHead({ title, sub, actions }: {
  title: string; sub?: string; actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
