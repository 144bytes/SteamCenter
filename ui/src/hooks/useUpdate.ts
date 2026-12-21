import { useCallback, useEffect, useRef, useState } from "react";
import { errorMsg } from "../api/ipc";
import type { T } from "../i18n";

/** The update under way: null - nothing; "" - checking; a version - updating to it (the app restarts when done). */
export type UpdateState = string | null;

export interface Update {
  update: UpdateState;
  /** "Check for updates". `quiet` - the check at startup: says nothing unless the app is about to restart (a failure
   *  goes to the log only: the Rust side writes it there). */
  checkUpdate: (quiet?: boolean) => Promise<void>;
  /** The Rust side started an update by itself (an app whose backend checks at startup): show it like ours. */
  started: (version: string) => void;
}

/** One state of updating in the store: the button in Settings and the check at startup see each other's progress.
 *  `check` - null when this version is the latest. `auto` - the startup check is due; it runs once. */
export function useUpdate({ t, notify, check, install, auto }: {
  t: T;
  notify: (text: string, kind?: "ok" | "err") => void;
  check: () => Promise<string | null>;
  install: () => Promise<void>;
  auto?: boolean;
}): Update {
  const [update, setUpdate] = useState<UpdateState>(null);
  const running = useRef(false);

  const checkUpdate = useCallback(async (quiet = false) => {
    if (running.current) return;
    running.current = true;
    setUpdate("");
    try {
      const version = await check();
      if (!version) {
        if (!quiet) notify(t("settings.up_to_date"), "ok");
        setUpdate(null);
        return;
      }
      setUpdate(version);
      if (quiet) notify(t("update.auto", { version }), "ok");
      await install();
    } catch (err) {
      if (!quiet) notify(t.msg(errorMsg(err)), "err");
      setUpdate(null);
    } finally {
      running.current = false;
    }
  }, [check, install, notify, t]);

  const started = useCallback((version: string) => {
    setUpdate(version);
    notify(t("update.auto", { version }), "ok");
  }, [notify, t]);

  const checked = useRef(false);
  useEffect(() => {
    if (!auto || checked.current) return;
    checked.current = true;
    void checkUpdate(true);
  }, [auto, checkUpdate]);

  return { update, checkUpdate, started };
}
