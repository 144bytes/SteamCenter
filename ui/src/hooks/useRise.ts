import { useEffect, useState } from "react";

// What each list showed the last time its rows arrived: coming back to a page with the same rows plays nothing.
const shown = new Map<string, string>();

/** How a set of rows arrives (`.rise` in components.css): when first shown, when data replaces placeholders and when
 *  the filter, search or sort changes - not on an auto-refresh or a changed row. `list` is remembered between visits;
 *  `ready` - false while waiting for data. Put `rise` and `key` on the rows' parent. */
export function useRise(list: string, shows: unknown = "", ready = true): { rise: string; key: string } {
  const key = typeof shows === "string" ? shows : JSON.stringify(shows) ?? "";
  // The `shows` whose arrival has been played already (or needs none).
  const [played, setPlayed] = useState<string | null>(() => (shown.get(list) === key ? key : null));
  const on = ready && played !== key;

  useEffect(() => {
    if (!on) return;
    shown.set(list, key);
    // Once the rows are in place the class goes: rows moved or added later arrive without it.
    const done = setTimeout(() => setPlayed(key), 600);
    return () => clearTimeout(done);
  }, [on, list, key]);

  return { rise: on ? "rise" : "", key };
}
