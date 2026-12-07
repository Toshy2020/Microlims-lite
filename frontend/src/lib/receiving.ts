/**
 * Normalises pasted dates: yyyy-mm-dd, dd/mm/yyyy, dd.mm.yyyy (optionally with hh:mm) or mm/yyyy (first day of the month).
 * Unknown text is returned as typed.
 */
export function normaliseDate(text: string, withTime: boolean): string {
  const t = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t);
  let y: string, mo: string, d: string, h: string | undefined, mi: string | undefined;
  if (m) [, y, mo, d, h, mi] = m;
  else if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(t))) [, d, mo, y, h, mi] = m;
  else if ((m = /^(\d{1,2})[/.](\d{4})$/.exec(t)) && +m[1] >= 1 && +m[1] <= 12) [, mo, y] = m, d = "1";
  else return t;
  const p = (s: string) => s.padStart(2, "0");
  const date = `${y}-${p(mo)}-${p(d)}`;
  return withTime ? `${date}T${p(h ?? "08")}:${mi ?? "00"}` : date;
}
