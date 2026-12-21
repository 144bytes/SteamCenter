import { Trash2 } from "lucide-react";
import { IconButton } from "./Controls";
import type { ReactNode } from "react";
import { ActionButton } from "./Button";
import { useStore } from "../../state/store";

/** The strip of actions that appears once something in a list is picked. */
export function BulkBar({ selection, onDelete, children }: {
  selection: { count: number; total: number; clear: () => void };
  onDelete?: () => void;
  children?: ReactNode;
}) {
  const { t } = useStore();
  if (!selection.count) return null;
  return (
    <div className="bulk-bar">
      <span className="bulk-count">{t("list.selected", { n: selection.count, total: selection.total })}</span>
      {children}
      <span className="spacer" />
      <ActionButton variant="ghost" size="sm" onClick={selection.clear}>{t("list.clear_selection")}</ActionButton>
      {onDelete && <IconButton destructive label={t("common.delete")} icon={Trash2} onClick={onDelete} />}
    </div>
  );
}
