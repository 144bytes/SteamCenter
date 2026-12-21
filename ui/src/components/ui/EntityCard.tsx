import type { ReactNode } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { IconButton } from "./Controls";
import { RowMenu } from "./RowMenu";
import { Check } from "./Fields";
import { ICON } from "./icons";
import { useStore } from "../../state/store";

/** A card that opens: facts (MetaRow), sections (SectionHead + DataTable), the foot. `icon` and `kind` say what it is. */
export function EntityCard({ id, open, onToggle, icon: Icon, kind, name, sub, pills, status, action, onEdit,
                             editLabel, menuActions, alert, picked, onPick, footer, children }: {
  id?: string;
  open: boolean;
  onToggle: () => void;
  icon: LucideIcon;
  kind: string;
  name: string;
  /** No such fact - no line, never a "-". */
  sub?: string;
  /** Two short facts before the status ("3 campaigns"); a narrow window hides them. */
  pills?: [string, string];
  status: ReactNode;
  /** The main action, next to "Edit". */
  action?: ReactNode;
  onEdit?: () => void;
  /** The second action's word when it is not "Edit". */
  editLabel?: string;
  menuActions?: { label: string; run: () => void; icon: LucideIcon; danger?: boolean; disabled?: boolean }[];
  /** Something is wrong with it: the frame and the badge turn red. */
  alert?: boolean;
  /** With `onPick` the card has a tick in front (BulkBar). */
  picked?: boolean;
  onPick?: () => void;
  /** Optional groups for frequent actions. Keep destructive commands in the overflow menu. */
  footer?: { left?: ReactNode; right?: ReactNode };
  children?: ReactNode;
}) {
  const { t } = useStore();
  const cls = ["entity", onPick && "pick", pills && "pills", alert && "alert"]
    .filter(Boolean).join(" ");
  return (
    <div className={cls} id={id}>
      <div className="entity-head" onClick={onToggle}>
        {onPick && (
          <span className="entity-pick" onClick={(e) => e.stopPropagation()}>
            <Check checked={!!picked} onChange={onPick} />
          </span>
        )}
        <button type="button" className="chevron-toggle" aria-label={name} aria-expanded={open}><ChevronRight {...ICON} className={`i chevron${open ? " open" : ""}`} /></button>
        <span className="entity-badge" title={kind} aria-label={kind}>
          <Icon {...ICON} />
        </span>
        <div className="entity-id">
          <div className="entity-name" title={name}>{name}</div>
          {sub && <div className="entity-sub" title={sub}>{sub}</div>}
        </div>
        {pills && <span className="pill slot-1" title={pills[0]}>{pills[0]}</span>}
        {pills && <span className="pill slot-2" title={pills[1]}>{pills[1]}</span>}
        <span className="entity-status">{status}</span>
        <div className="entity-action inline-actions" onClick={e => e.stopPropagation()}>
          {action}
          {onEdit && <IconButton label={editLabel ?? t("common.edit")} icon={Pencil} onClick={onEdit} />}
          {!!menuActions?.length && <RowMenu label={t("list.actions")}
            items={menuActions.map(({ label, icon, danger, disabled }, index) =>
              ({ key: String(index), label, icon, danger, disabled }))}
            onPick={index => menuActions[Number(index)].run()} />}
        </div>
      </div>
      {open && (
        <div className="entity-body">
          {children}
          {footer && (
            <div className="card-actions entity-foot">
              {footer.left && <div className="entity-foot-group">{footer.left}</div>}
              {footer.right && <div className="entity-foot-group end">{footer.right}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
