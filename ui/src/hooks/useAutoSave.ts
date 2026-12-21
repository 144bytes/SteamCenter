import { useEffect, useRef } from "react";

/** Undefined cancels an incomplete edit. Flush a valid draft when leaving the page. */
export function useAutoSave<T>(commit: (value: T) => void, delay = 300) {
  const pending = useRef<() => void>();
  const timer = useRef<number>();
  function flush() {
    window.clearTimeout(timer.current);
    const save = pending.current;
    pending.current = undefined;
    save?.();
  }
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);
  return (value: T | undefined) => {
    window.clearTimeout(timer.current);
    pending.current = value === undefined ? undefined : () => commit(value);
    if (pending.current) timer.current = window.setTimeout(flush, delay);
  };
}
