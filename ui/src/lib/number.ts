/** With this many decimals, in the interface's language: "58.4", in Russian "58,4". */
export function fixed(v: number, digits: number, lang: string): string {
  return v.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
