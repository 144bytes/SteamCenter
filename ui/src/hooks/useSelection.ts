import { useCallback, useMemo, useState } from "react";

export interface Selection {
  /** In the order the list shows them. */
  ids: string[];
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  toggleAll: () => void;
  clear: () => void;
  count: number;
  total: number;
}

/** Filtered against the live ids on every render, so a deleted record drops out. */
export function useSelection(all: string[]): Selection {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const key = all.join("\u0000");

  const ids = useMemo(() => all.filter((id) => picked.has(id)), [key, picked]);

  const toggle = useCallback((id: string) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setPicked((cur) => (all.length > 0 && all.every((id) => cur.has(id)) ? new Set() : new Set(all)));
  }, [key]);

  const clear = useCallback(() => setPicked(new Set()), []);

  return {
    ids, count: ids.length, total: all.length,
    has: (id: string) => picked.has(id),
    toggle, toggleAll, clear,
  };
}
