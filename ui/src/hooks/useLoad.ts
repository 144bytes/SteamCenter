import { useCallback, useEffect, useRef, useState } from "react";
import { errorMsg } from "../api/ipc";
import { useStore } from "../state/store";
import type { Msg } from "../i18n";
import type { Snapshot } from "../api/types";

/** Data older than this is read again when a page opens or the window comes back to the front. */
const STALE_MS = 60_000;

/** What was last read, by key: a page opened again shows it at once and reads anew only if it is stale. */
const cache = new Map<string, { data: unknown; at: number }>();
/** Reads under way, by key: a page opened while its data is being read waits for that read, not a second one. */
const running = new Map<string, Promise<unknown>>();

/** The account and language Steam data belongs to: part of every key, so another account reads anew. */
export function steamKey(s: Snapshot): string {
  return `${s.account?.steamid ?? ""}/${s.settings.language}`;
}

/** Reads started, by key: only the latest one's answer is kept. */
const started = new Map<string, number>();

/** Read `key`, or join the read under way; `fresh` - start a new one (after a change, an older read is out of date). */
function read<R>(key: string, load: () => Promise<R>, fresh = false): Promise<R> {
  const now = running.get(key);
  if (now && !fresh) return now as Promise<R>;
  const n = (started.get(key) ?? 0) + 1;
  started.set(key, n);
  const p: Promise<R> = load()
    .then((data) => {
      if (started.get(key) === n) cache.set(key, { data, at: Date.now() });
      return data;
    })
    .finally(() => { if (running.get(key) === p) running.delete(key); });
  running.set(key, p);
  return p;
}

/** Forget what was read under keys starting with `prefix`: changed from another page, read anew when next shown. */
export function expire(prefix: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
}

/** Read ahead, in the background: the page then opens with its data already there. Failures are left to the page. */
export function prefetch<R>(key: string, load: () => Promise<R>): Promise<void> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < STALE_MS) return Promise.resolve();
  return read(key, load).then(() => undefined, () => undefined);
}

/** Steam data a page shows, by `key` (what it is, and for which account and language): shown at once from what was
 *  read before and read anew if that is older than a minute, again on `reload` (pages call it after their own
 *  changes), and by itself when the window comes back to the front and the data is stale - so there is no
 *  "Refresh" button. `onFocus: false` - not by itself (a load that costs something, like asking the Steam client).
 *  `set` - the page already knows the new data (a change answered with it). A failed load keeps what was shown and
 *  tells why in `error`. */
export function useLoad<R>(load: () => Promise<R>, key: string, { onFocus = true }: { onFocus?: boolean } = {}) {
  const { t } = useStore();
  const [data, setData] = useState<R | null>(() => (cache.get(key)?.data as R | undefined) ?? null);
  const [error, setError] = useState<Msg | null>(null);
  const [loading, setLoading] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;
  // Only the latest load's answer counts: a slow earlier one must not overwrite it.
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    const k = keyRef.current;
    setLoading(true);
    try {
      // A reload after a change must not get the answer of a read that started before it.
      const result = await read(k, () => loadRef.current(), true);
      if (mine === seq.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) setError(errorMsg(err));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Another key: an answer still on its way for the previous one no longer counts.
    const mine = ++seq.current;
    const hit = cache.get(key);
    setData((hit?.data as R | undefined) ?? null);
    setError(null);
    if (hit && Date.now() - hit.at < STALE_MS) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // Joins a read already under way (a prefetch).
    read(key, () => loadRef.current())
      .then((result) => { if (mine === seq.current) { setData(result); setError(null); } })
      .catch((err) => { if (mine === seq.current) setError(errorMsg(err)); })
      .finally(() => { if (mine === seq.current) setLoading(false); });
  }, [key]);

  useEffect(() => {
    if (!onFocus) return;
    const back = () => {
      const at = cache.get(keyRef.current)?.at ?? 0;
      if (at && Date.now() - at > STALE_MS) void reload();
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [onFocus, reload]);

  const set = useCallback((value: R) => {
    seq.current++;
    const k = keyRef.current;
    started.set(k, (started.get(k) ?? 0) + 1);
    cache.set(k, { data: value, at: Date.now() });
    setData(value);
    setError(null);
    setLoading(false);
  }, []);

  return { data, loading, reload, set, error: error && t.msg(error), errorCode: error?.code ?? null };
}
