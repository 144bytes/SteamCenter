/** Calls into the Rust side over Tauri IPC. Errors arrive as a message code (`Msg`) and are translated on screen. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Msg } from "../i18n";
import type {
  Achievements,
  Appearance, Backup, Game, ItemKind, LogLine, MemScan, Person, ProcessInfo, Profile, Progress, Session, Settings, Snapshot,
  WishItem,
} from "./types";

class IpcError extends Error {
  constructor(public msg: Msg) {
    super(msg.code);
  }
}

/** An error that came without a code (for example, from Windows): its text, shown as is. */
const raw = (err: unknown): Msg => ({ code: "raw", params: { text: String(err) } });

/** Demo data for viewing the design, only in development: in a regular browser (`npm run dev`), or in the app's own
 *  window started with `VITE_DEMO=1` (no Steam account needed). */
const DEMO = import.meta.env.DEV && (!("__TAURI_INTERNALS__" in window) || import.meta.env.VITE_DEMO === "1");

/** A failed call: the error the Rust side sent (a `Msg`), or any other one as text. */
function fail(err: unknown): never {
  throw new IpcError(typeof err === "object" && err && "code" in err ? err as Msg : raw(err));
}

async function call<R>(cmd: string, args?: Record<string, unknown>): Promise<R> {
  // Outside `try`: so the build drops this line together with the demo.
  if (DEMO) return (await import("../dev/demo")).demoCall(cmd, args).catch(fail) as Promise<R>;
  try {
    return await invoke<R>(cmd, args);
  } catch (err) {
    fail(err);
  }
}

export function errorMsg(err: unknown): Msg {
  return err instanceof IpcError ? err.msg : raw(err);
}

export const ipc = {
  state: () => call<Snapshot>("get_state"),
  saveSettings: (settings: Settings) => call<void>("save_settings", { settings }),
  logs: () => call<LogLine[]>("get_logs"),
  /** `filter` - the file type name in the save dialog. */
  saveReport: (filter: string) => call<string | null>("save_report", { filter }),
  /** A Steam page in the default browser. */
  openUrl: (url: string) => call<void>("open_url", { url }),
  openWindow: () => call<void>("open_window"),
  /** `force` - the user already confirmed quitting while an operation runs. */
  quit: (force: boolean) => call<void>("quit", { force }),

  signIn: () => call<void>("sign_in"),
  signInCommunity: () => call<void>("sign_in_community"),
  signInToken: (token: string) => call<void>("sign_in_token", { token }),
  signOut: () => call<void>("sign_out"),

  library: () => call<Game[]>("get_library"),
  /** The games that have achievements, with their count. */
  achievementGames: () => call<Game[]>("get_achievement_games"),
  /** Returns how many games changed. */
  setPrivate: (appids: number[], isPrivate: boolean) => call<number>("set_private", { appids, private: isPrivate }),
  freeGames: (appids: number[]) => call<number[]>("get_free_games", { appids }),
  backups: () => call<Backup[]>("list_backups"),
  restoreBackup: (name: string) => call<number>("restore_backup", { name }),

  profile: () => call<Profile>("get_profile"),
  appearance: () => call<Appearance>("get_appearance"),
  /** An empty `id` takes the worn item off. */
  setItem: (kind: ItemKind, id: string) => call<void>("set_item", { kind, id }),
  setTheme: (id: string) => call<void>("set_theme", { id }),

  /** Read the badges again: the games with card drops left (they arrive in the snapshot). */
  loadCards: () => call<void>("load_cards"),
  achievements: (appid: number) => call<Achievements>("get_achievements", { appid }),
  setAchievements: (appid: number, unlock: string[], lock: string[]) =>
    call<Achievements>("set_achievements", { appid, unlock, lock }),
  idleStart: () => call<void>("idle_start"),
  idleStop: () => call<void>("idle_stop"),
  /** Run a game by hand until stopped (play time, card drops). */
  playStart: (appid: number) => call<void>("play_start", { appid }),
  playStop: (appid: number) => call<void>("play_stop", { appid }),
  playStopAll: () => call<void>("play_stop_all"),

  friends: () => call<Person[]>("get_friends"),
  /** Returns how many were removed. */
  removeFriends: (steamids: string[]) => call<number>("remove_friends", { steamids }),
  sessions: () => call<Session[]>("get_sessions"),
  memProcesses: () => call<ProcessInfo[]>("mem_processes"),
  memScan: (pid: number, value: number, next: boolean) => call<MemScan>("mem_scan", { pid, value, next }),
  memWrite: (pid: number, address: number, value: number) => call<MemScan>("mem_write", { pid, address, value }),

  wishlist: () => call<WishItem[]>("get_wishlist"),
  removeWishlist: (appids: number[]) => call<number>("remove_wishlist", { appids }),

  checkUpdate: () => call<string | null>("check_update"),
  installUpdate: () => call<void>("install_update"),
};

/** Subscription to a Rust-side event; returns the unsubscribe. */
function on<P>(event: string, handler: (payload: P) => void): () => void {
  if (DEMO) return () => undefined;
  const p = listen<P>(event, (e) => handler(e.payload));
  return () => { void p.then((un) => un()); };
}

/** "state" - data changed, "log" - a new log line. */
export const onState = (handler: () => void) => on("state", () => handler());
export const onLog = (handler: (line: LogLine) => void) => on("log", handler);
/** A message the Rust side shows by itself (the sign-in finished or failed). */
export const onNotice = (handler: (n: { kind: "ok" | "err"; msg: Msg }) => void) => on("notice", handler);
/** The running operation's progress; null - it ended. */
export const onProgress = (handler: (p: Progress | null) => void) => on("progress", handler);
/** "Quit" from the tray while an operation runs: the main window asks first. */
export const onQuitRequested = (handler: () => void) => on("quit-requested", () => handler());
