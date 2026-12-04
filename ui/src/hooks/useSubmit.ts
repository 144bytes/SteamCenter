import { useCallback, useState } from "react";
import { errorMsg } from "../api/ipc";
import { useStore } from "../state/store";

/** How a window saves: it closes only when the request went through, and a refusal is shown inside it, by the fields.
 *  The snapshot is read again either way. */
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
  return { busy, error, run };
}
