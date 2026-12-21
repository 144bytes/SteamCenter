/** Serialize full-document saves. A rejected edit must not leak into a later one. */
export function settingsQueue<S>() {
  let tail: Promise<void> | undefined;
  let committed: S | undefined;

  return (initial: S, change: (draft: S) => void, write: (next: S) => Promise<boolean | null>) => {
    if (!tail) committed = initial;
    const save = async () => {
      const next = structuredClone(committed!);
      change(next);
      const result = await write(next);
      if (result) committed = next;
      return result;
    };
    const pending = (tail ?? Promise.resolve()).then(save);
    const done = pending.then(clear, clear);
    function clear() {
      if (tail === done) {
        tail = undefined;
        committed = undefined;
      }
    }
    tail = done;
    return pending;
  };
}
