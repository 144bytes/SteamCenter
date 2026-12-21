import { useCallback, useState } from "react";
import { errorMsg } from "../api/ipc";
import { useStore } from "../state/store";

/** A window closes only when the request went through; a refusal is shown inside it. */
export function useSubmit() {
  const { refresh, t } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (request: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await request();
      return true;
    } catch (err) {
      setError(t.msg(errorMsg(err)));
      return false;
    } finally {
      await refresh();
      setBusy(false);
    }
  }, [refresh, t]);
  /** A refusal the window finds itself, before asking. */
  const refuse = useCallback((text: string) => setError(text), []);
  return { busy, error, run, refuse };
}
