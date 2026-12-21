import { ipc } from "../api/ipc";
import { useStore } from "../state/store";
import type { Settings } from "../api/types";

import { settingsQueue } from "./settingsQueue";

const enqueue = settingsQueue<Settings>();

export function useSaveSettings() {
  const { act, snapshot } = useStore();
  return (change: (s: Settings) => void) =>
    enqueue(snapshot!.settings, change, next => act(async () => {
      await ipc.saveSettings(next);
      // A successful void command also returns null over IPC. Reserve null for errors.
      return true;
    }));
}
