import { useCallback, useEffect, useRef, useState } from "react";
import { errorMsg } from "../api/ipc";
import { useStore } from "../state/store";
import type { Msg } from "../i18n";

/** Data older than this is read again when a page opens or the window comes back to the front. */
const STALE_MS = 60_000;

/** What was last read, by name: a page opened again shows it at once and reads anew only if it is stale. */
const cache = new Map<string, { data: unknown; rev: string; at: number }>();
/** Reads under way: a page opened while its data is being read waits for that read, not a second one. */
const running = new Map<string, { answer: Promise<unknown>; rev: string }>();
/** Reads started: only the latest one's answer is kept. */
const started = new Map<string, number>();

function start(name: string): number {
  const n = (started.get(name) ?? 0) + 1;
  started.set(name, n);
  return n;
}

function fresh(name: string, rev: string): boolean {
  const hit = cache.get(name);
  return !!hit && hit.rev === rev && Date.now() - hit.at < STALE_MS;
}

/** Read `name`, or join the same read under way; `again` - start a new one (after a change, an older read is out of date). */
function read<R>(name: string, rev: string, load: () => Promise<R>, again = false): Promise<R> {
  const now = running.get(name);
  if (now && now.rev === rev && !again) return now.answer as Promise<R>;
  const n = start(name);
  const answer: Promise<R> = load()
    .then((data) => {
      if (started.get(name) === n) cache.set(name, { data, rev, at: Date.now() });
      return data;
    })
    .finally(() => { if (running.get(name)?.answer === answer) running.delete(name); });
  running.set(name, { answer, rev });
  return answer;
}

/** Forget what was read under names starting with `prefix`: changed from another page, read anew when next shown. */
export function expire(prefix: string): void {
  for (const name of [...cache.keys(), ...running.keys()]) {
    if (!name.startsWith(prefix)) continue;
    start(name);
    cache.delete(name);
    running.delete(name);
  }
}

/** Read ahead, in the background: the page then opens with its data already there. Failures are left to the page. */
export function prefetch<R>(name: string, load: () => Promise<R>): Promise<void> {
  if (fresh(name, "")) return Promise.resolve();
  return read(name, "", load).then(() => undefined, () => undefined);
}

export interface Loaded<R> {
  data: R | null;
  loading: boolean;
  /** Why the last read failed; `data` keeps what was read before. `LoadError` shows both cases. */
  error: string | null;
  errorCode: string | null;
  /** After the page's own change. */
  reload: () => Promise<void>;
  /** The page already knows the new data: a change answered with it. */
  set: (value: R) => void;
}

/** Data a page reads by itself, so it needs no "Refresh" button: shown at once from what was read before, read anew if
 *  older than a minute, when `rev` changes and when the window comes back to the front. `name` says whose data it is
 *  (another account, another name: the old data is not shown); `rev` - its version (the old data stays until the new
 *  comes). `onFocus: false` - not by itself, when a read costs something. */
export function useLoad<R>(name: string, load: () => Promise<R>, { rev = "", onFocus = true }: { rev?: string; onFocus?: boolean } = {}): Loaded<R> {
  const { t } = useStore();
  const [data, setData] = useState<R | null>(() => (cache.get(name)?.data as R | undefined) ?? null);
  const [error, setError] = useState<Msg | null>(null);
  const [loading, setLoading] = useState(false);
  const now = useRef({ name, rev, load });
  now.current = { name, rev, load };
  // Only the latest load's answer counts: a slow earlier one must not overwrite it.
  const seq = useRef(0);

  const take = useCallback(async (again: boolean) => {
    const mine = ++seq.current;
    const { name, rev, load } = now.current;
    setLoading(true);
    try {
      const result = await read(name, rev, load, again);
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
  const reload = useCallback(() => take(true), [take]);

  useEffect(() => {
    // An answer still on its way for the previous name or version no longer counts.
    seq.current++;
    setData((cache.get(name)?.data as R | undefined) ?? null);
    setError(null);
    setLoading(false);
    if (!fresh(name, rev)) void take(false);
  }, [name, rev, take]);

  useEffect(() => {
    if (!onFocus) return;
    const back = () => {
      if (!fresh(now.current.name, now.current.rev)) void take(false);
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [onFocus, take]);

  const set = useCallback((value: R) => {
    seq.current++;
    const { name, rev } = now.current;
    start(name);
    cache.set(name, { data: value, rev, at: Date.now() });
    setData(value);
    setError(null);
    setLoading(false);
  }, []);

  return { data, loading, reload, set, error: error && t.msg(error), errorCode: error?.code ?? null };
}
