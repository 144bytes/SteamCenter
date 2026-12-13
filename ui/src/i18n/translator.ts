import { en } from "./locales/en";
import { ru } from "./locales/ru";

export type Lang = "en" | "ru";

/** Native settings already contain the Windows choice. Browser demos use the browser locale. */
export function interfaceLanguage(value?: unknown, locale = globalThis.navigator?.language): Lang {
  if (value === "ru" || value === "en") return value;
  return /^(ru|uk)(-|$)/i.test(locale ?? "") ? "ru" : "en";
}

export const LANGS: readonly Lang[] = ["en", "ru"];

export type Key = keyof typeof en;

export interface Msg {
  code: string;
  params?: Record<string, unknown>;
}

function isMsg(value: unknown): value is Msg {
  return typeof value === "object" && value !== null
    && typeof (value as Msg).code === "string";
}

export function makeTranslator(lang: Lang) {
  const dict: Record<string, string> = lang === "ru" ? ru : en;

  function fill(text: string, params?: Record<string, unknown>): string {
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (_all, name: string) => {
      const value = params[name];
      if (isMsg(value)) return t.msg(value);
      return value === undefined || value === null ? "" : String(value);
    });
  }

  /** Checked by the compiler. */
  function t(key: Key, params?: Record<string, unknown>): string {
    return fill(dict[key], params);
  }

  /** Built at run time - a state, a media kind. */
  t.dyn = function dyn(key: string, params?: Record<string, unknown>): string {
    return fill(dict[key] ?? (en as Record<string, string>)[key] ?? key, params);
  };

  /** "raw" - text from outside the app, shown as it came. */
  t.msg = function translate(message: Msg | null | undefined): string {
    if (!message) return "";
    if (message.code === "raw") return String(message.params?.text ?? "");
    return t.dyn(message.code, message.params);
  };

  t.lang = lang;
  return t;
}
