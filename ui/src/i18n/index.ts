import { makeTranslator, type Lang } from "./translator";
export { LANGS, interfaceLanguage, type Lang, type Key, type Msg } from "./translator";

export function makeT(lang: Lang) {
  const t = makeTranslator(lang);
  function one(n: number): boolean {
    return new Intl.PluralRules(lang).select(n) === "one";
  }

  /** Play time (minutes) in hours, one decimal, in the language's format. */
  function hours(minutes: number): string {
    const h = (minutes / 60).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return t("unit.hours", { h });
  }

  /** How long something has run (seconds): minutes under an hour, hours after. */
  function duration(seconds: number): string {
    const m = Math.max(0, Math.floor(seconds / 60));
    return m < 60 ? t("unit.minutes", { m }) : hours(m);
  }

  /** A date (unix seconds); 0 - unknown. */
  function date(unix: number): string {
    return unix ? new Date(unix * 1000).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" }) : "-";
  }

  /** A date and time (unix seconds). */
  function time(unix: number): string {
    return new Date(unix * 1000).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
  }
  return Object.assign(t, { one, hours, duration, date, time });
}

export type T = ReturnType<typeof makeT>;
