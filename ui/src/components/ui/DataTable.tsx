import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ActionButton } from "./Button";
import { Check } from "./Fields";
import { Confirm } from "./Modal";
import { RowMenu } from "./RowMenu";
import { useStore } from "../../state/store";
import { useRise } from "../../hooks/useRise";
import { useSortable } from "../../hooks/useSortable";

/** One column. Words to the left, figures to the right in mono; the head is aligned as its cells. */
export interface Column<Row> {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  /** px, padding included. Every column but the main one has it: the main takes what is left. */
  width?: number;
  /** The main column only: the least it keeps while a secondary column could make room for it (default 160). */
  minWidth?: number;
  /** Hidden when the table is too narrow for the main column; the higher, the sooner. */
  priority?: number;
  render: (row: Row) => ReactNode;
  /** The cell's own class (a quiet colour, mono). */
  className?: string;
}

/** A row's action: a quiet small button, or a line in its "…". */
export interface RowAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** What the action does, when the label alone doesn't say it (a tooltip). */
  title?: string;
}

/** A line of "…". `danger` actions live only here; `confirm` - the question the table asks first (a page that asks
 *  its own leaves it out). */
export interface RowMenuAction extends RowAction {
  icon: LucideIcon;
  danger?: boolean;
  confirm?: string;
}

/** At most one safe action in sight (`main`), the rest in "…" (`menu`). */
export interface RowActions {
  main?: RowAction;
  menu?: RowMenuAction[];
}

/** Ticks in front of the rows; the page owns what is ticked. */
export interface RowSelection {
  has: (key: string) => boolean;
  toggle: (key: string) => void;
  toggleAll: () => void;
  count: number;
  total: number;
}

/** The main column's least width while a secondary column could make room (unless it says less). */
const MAIN_MIN = 160;

/** The one table of the family. Rows 40 high (48 with `tall`); the actions' head is empty for the eye, named for a
 *  screen reader. `name` and `shows` - see useRise. `rows` stay in the order given (`onReorder` - dragged).
 *  `detail` - what opens under a row, null while closed. */
export function DataTable<Row>({ name, shows, columns, rows, rowKey, tall, actions, selection, onRowClick,
                                 rowClass, rowId, detail, onReorder, loading, empty, emptyAction, foot }: {
  name: string;
  shows?: unknown;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  tall?: boolean;
  actions?: (row: Row) => RowActions | null | undefined;
  selection?: RowSelection;
  onRowClick?: (row: Row) => void;
  rowClass?: (row: Row) => string | undefined;
  /** The DOM id of a row, for a link that scrolls to it. */
  rowId?: (row: Row) => string;
  detail?: (row: Row) => ReactNode;
  onReorder?: (keys: string[]) => Promise<unknown>;
  loading?: boolean;
  empty: string;
  emptyAction?: ReactNode;
  foot?: ReactNode;
}) {
  const { t } = useStore();
  const [asking, setAsking] = useState<RowMenuAction | null>(null);
  const keys = rows.map(rowKey);
  const drag = useSortable(keys, onReorder ?? (async () => undefined));
  const body = useRise(name, shows, rows.length > 0 && !loading);
  const hidden = useHiding(columns, rows.length > 0 || !!loading);

  const offers = new Map(rows.map((r) => [rowKey(r), actions?.(r) ?? null]));
  const withMain = [...offers.values()].some((a) => a?.main);
  const withMenu = [...offers.values()].some((a) => a?.menu?.length);

  if (!rows.length && !loading) {
    return (
      <div className="data-table-wrap">
        <div className="data-table-empty">
          <span>{empty}</span>
          {emptyAction}
        </div>
      </div>
    );
  }

  const cols = columns.filter((c) => !hidden.keys.has(c.key));
  const span = cols.length + (selection ? 1 : 0) + (withMain || withMenu ? 1 : 0);
  const order = onReorder ? drag.order.map((k) => rows[keys.indexOf(k)]).filter((r) => r !== undefined) : rows;
  const align = (c: Column<Row>) => (c.align && c.align !== "left" ? c.align : "");

  return (
    <div className="data-table-wrap" ref={hidden.wrap}>
      <table className={`data-table${tall ? " tall" : ""}`}>
        <colgroup>
          {selection && <col className="data-table-pick" />}
          {cols.map((c) => <col key={c.key} style={c.width ? { width: c.width } : undefined} />)}
          {(withMain || withMenu) && <col className={`data-table-acts${withMain ? " has-main" : ""}${withMenu ? " has-menu" : ""}`} />}
        </colgroup>
        <thead>
          <tr>
            {selection && (
              <th className="center">
                <Check checked={selection.total > 0 && selection.count === selection.total}
                       mixed={selection.count > 0 && selection.count < selection.total}
                       disabled={!selection.total || loading} title={t("list.select_all")} onChange={selection.toggleAll} />
              </th>
            )}
            {cols.map((c) => <th key={c.key} className={align(c) || undefined} data-col={c.key}>{c.label}</th>)}
            {(withMain || withMenu) && <th aria-label={t("list.actions")} />}
          </tr>
        </thead>
        {loading && !rows.length ? (
          <tbody aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <tr key={i} className="data-table-placeholder">
                {Array.from({ length: span }, (_, j) => <td key={j}><span className="skeleton" /></td>)}
              </tr>
            ))}
          </tbody>
        ) : (
          <tbody key={body.key} {...(onReorder ? drag.listProps : {})}
                 className={[onReorder && drag.listProps.className, body.rise].filter(Boolean).join(" ") || undefined}>
            {order.map((row) => {
              const key = rowKey(row);
              const item = onReorder ? drag.itemProps(key) : null;
              const offer = offers.get(key);
              const more = detail?.(row);
              const cls = [item?.className, selection?.has(key) && "picked", onRowClick && "clickable",
                           more != null && "open", rowClass?.(row)].filter(Boolean).join(" ");
              return (
                <Fragment key={key}>
                  <tr id={rowId?.(row)} className={cls || undefined}
                      ref={item?.ref} onPointerDown={item?.onPointerDown} onClickCapture={item?.onClickCapture}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      onKeyDown={onRowClick ? (e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      } : undefined}>
                    {selection && (
                      <td className="center" onClick={(e) => e.stopPropagation()}>
                        <Check checked={selection.has(key)} onChange={() => selection.toggle(key)} />
                      </td>
                    )}
                    {cols.map((c) => {
                      const value = c.render(row);
                      const text = typeof value === "string" || typeof value === "number" ? String(value) : undefined;
                      return (
                        <td key={c.key} className={[align(c), c.className].filter(Boolean).join(" ") || undefined}
                            title={text}>
                          {value}
                        </td>
                      );
                    })}
                    {(withMain || withMenu) && (
                      <td className="data-table-actions" onClick={(e) => e.stopPropagation()}>
                        <span className="data-table-actions-row">
                          {offer?.main && (
                            <ActionButton variant="ghost" size="sm" disabled={offer.main.disabled} title={offer.main.title}
                                          onClick={offer.main.onClick}>
                              {offer.main.label}
                            </ActionButton>
                          )}
                          {offer?.menu?.length ? (
                            <RowMenu label={t("list.actions")}
                                     items={offer.menu.map((m, i) => ({ key: String(i), label: m.label, icon: m.icon,
                                                                        danger: m.danger, disabled: m.disabled }))}
                                     onPick={(i) => {
                                       const m = offer.menu![Number(i)];
                                       if (m.confirm) setAsking(m);
                                       else m.onClick();
                                     }} />
                          ) : withMenu && <span className="data-table-menu-slot" />}
                        </span>
                      </td>
                    )}
                  </tr>
                  {more != null && (
                    <tr className="data-table-detail">
                      <td colSpan={span}>{more}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        )}
      </table>
      {foot && <div className="data-table-foot">{foot}</div>}
      {asking && (
        <Confirm title={asking.label} action={asking.label} danger text={asking.confirm!}
                 onCancel={() => setAsking(null)}
                 onConfirm={() => { const m = asking; setAsking(null); m.onClick(); }} />
      )}
    </div>
  );
}

/** Which secondary columns a table hides at its own width (not the window's): measured before the first paint, after
 *  every render and on every resize. */
function useHiding<Row>(columns: Column<Row>[], present: boolean) {
  const wrap = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const optional = columns.filter((c) => c.priority !== undefined)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const keys = new Set(optional.slice(0, count).map((c) => c.key));

  const measure = useRef(() => {});
  measure.current = () => {
    const el = wrap.current;
    if (!el) return;
    const main = columns.find((c) => c.width === undefined);
    const least = main?.minWidth ?? MAIN_MIN;
    const others = [...el.querySelectorAll<HTMLElement>("thead th")]
      .filter((th) => th.dataset.col !== main?.key)
      .reduce((sum, th) => sum + th.getBoundingClientRect().width, 0);
    const width = (c: Column<Row>) => c.width ?? 0;
    let room = el.clientWidth - others;
    let next = count;
    if (room < least) {
      while (room < least && next < optional.length) room += width(optional[next++]);
    } else {
      while (next > 0 && room - width(optional[next - 1]) >= least) room -= width(optional[--next]);
    }
    if (next !== count) setCount(next);
  };
  useLayoutEffect(() => measure.current());
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const watch = new ResizeObserver(() => measure.current());
    watch.observe(el);
    return () => watch.disconnect();
  }, [present]);

  return { wrap, keys };
}
