import { useState } from "react";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ICON } from "./icons";
import { Check } from "./Fields";
import { useStore } from "../../state/store";
import { useRise } from "../../hooks/useRise";

/** A list in one card. `name` and `shows` - see useRise; `countText` - "Items: 12"; `action` - for the ticked rows. */
export function ItemList({ name, shows, count, countText, selected, onSelectAll, disabled, action, children }: {
  name: string;
  shows?: unknown;
  count: number;
  countText: string;
  selected: number;
  onSelectAll: (all: boolean) => void;
  disabled?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useStore();
  const rows = useRise(name, shows, count > 0);
  return (
    <div className="item-list">
      <div className="item-list-head">
        <Check checked={count > 0 && selected === count} mixed={selected > 0 && selected < count}
               disabled={disabled || !count} title={t("list.select_all")} onChange={onSelectAll} />
        <span className="muted">{selected ? t("list.selected", { n: selected, total: count }) : countText}</span>
        {action}
      </div>
      {count
        ? <div className={`item-rows ${rows.rise}`} key={rows.key}>{children}</div>
        : <div className="item-list-empty muted">{t("list.empty")}</div>}
    </div>
  );
}

/** A tile that opens something: an icon, a title, one line, a chevron. */
export function LinkTile({ icon: Icon, title, sub, danger, onClick }: {
  icon: LucideIcon; title: string; sub?: string; danger?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" className={`link-tile${danger ? " danger" : ""}`} onClick={onClick}>
      <Icon {...ICON} />
      <span className="link-words">
        <span className="link-title">{title}</span>
        {sub && <span className="link-sub">{sub}</span>}
      </span>
      <ChevronRight {...ICON} />
    </button>
  );
}

/** Pictures that failed to load this run: never asked for again. A row shown anew - another page, a filter, a
 *  reload - would otherwise ask the server for the same missing picture each time. */
const broken = new Set<string>();

/** A picture that fails to load leaves a plain slot, so rows keep lining up. */
export function ItemIdentity({ image, wide, name, sub, mono }: {
  image: string;
  wide?: boolean;
  name: string;
  sub?: string;
  /** `sub` is an address or an ID. */
  mono?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const show = image && failed !== image && !broken.has(image);
  return (
    <div className="item-identity">
      <span className={`item-pic${wide ? " wide" : ""}`}>
        {show && <img src={image} alt="" loading="lazy" onError={() => { broken.add(image); setFailed(image); }} />}
      </span>
      <div className="item-id">
        <div className="item-name" data-tip={name}>{name}</div>
        {sub && <div className={`item-sub${mono ? " mono" : ""}`} data-tip={sub}>{sub}</div>}
      </div>
    </div>
  );
}

export function ItemRow({ checked, onCheck, image, wide, name, sub, mono, status, action, disabled }: {
  checked: boolean;
  onCheck: (v: boolean) => void;
  image: string;
  /** A wide thumbnail instead of a square icon. */
  wide?: boolean;
  name: string;
  sub: string;
  mono?: boolean;
  status?: ReactNode;
  action: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={`item-row${checked ? " checked" : ""}${status === undefined ? " no-status" : ""}`}>
      <Check checked={checked} onChange={onCheck} disabled={disabled} title={name} />
      <ItemIdentity image={image} name={name} wide={wide} sub={sub} mono={mono} />
      {status !== undefined && <span className="item-status">{status}</span>}
      <span className="item-action">{action}</span>
    </div>
  );
}
