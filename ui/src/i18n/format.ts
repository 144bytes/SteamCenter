/** Dates and times in the interface's language, not the browser's, with a 24-hour clock in both. No value or an unreadable
 *  one gives "": the components draw their muted "—" for it. */
import type { Lang } from "./translator";

/** Milliseconds or an ISO date. */
export type When = number | string | null | undefined;

const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-GB");

function write(at: When, lang: Lang, form: Intl.DateTimeFormatOptions): string {
  const date = new Date(at || NaN);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(locale(lang), form);
}

/** "14:05". */
export function clock(at: When, lang: Lang): string {
  return write(at, lang, { hour: "2-digit", minute: "2-digit" });
}

/** "15 Nov 2026". */
export function day(at: When, lang: Lang): string {
  return write(at, lang, { day: "numeric", month: "short", year: "numeric" });
}

/** "15 Nov, 14:05"; another year is named. */
export function dateTime(at: When, lang: Lang): string {
  const other = new Date(at || NaN).getFullYear() !== new Date().getFullYear();
  return write(at, lang, {
    day: "numeric", month: "short", year: other ? "numeric" : undefined, hour: "2-digit", minute: "2-digit",
  });
}

/** "14:05" today, the date as well on another day. */
export function when(at: When, lang: Lang): string {
  return new Date(at || NaN).toDateString() === new Date().toDateString() ? clock(at, lang) : dateTime(at, lang);
}
