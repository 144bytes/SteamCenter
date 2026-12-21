import { fixed } from "../lib/number";
import { makeTranslator, type Lang } from "./translator";
export { LANGS, interfaceLanguage, type Lang, type Key, type Msg } from "./translator";

export function makeT(lang: Lang) {
  const t = makeTranslator(lang);
  function one(n: number): boolean {
    return new Intl.PluralRules(lang).select(n) === "one";
  }

  /** Play time (minutes) in hours, one decimal, in the language's format. */
  function hours(minutes: number): string {
    return t("unit.hours", { h: fixed(minutes / 60, 1, lang) });
  }

  /** How long something has run (seconds): minutes under an hour, hours after. */
  function duration(seconds: number): string {
    const m = Math.max(0, Math.floor(seconds / 60));
    return m < 60 ? t("unit.minutes", { m }) : hours(m);
  }
  return Object.assign(t, { one, hours, duration });
}

export type T = ReturnType<typeof makeT>;
