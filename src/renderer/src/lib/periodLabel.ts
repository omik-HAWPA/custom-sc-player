import { monthDate, type Period, type Span } from "@shared/listening";
import { dateLocale, type Dict } from "@/i18n";

/** Calendar labels follow the active language, with a single year on each range. */
export function periodLabel({ span, start }: Period) {
  const year = String(monthDate(start).getFullYear());
  if (span === 12) return year;
  const locale = dateLocale();
  const name = (month: number) => monthDate(month).toLocaleDateString(locale, { month: "long" });
  const first = name(start);
  const title = first.charAt(0).toLocaleUpperCase(locale) + first.slice(1);
  return (span === 1 ? title : title + " – " + name(start + span - 1)) + " " + year;
}

export const spanLabel = (t: Dict, span: Span) => ({ 1: t.topMonth, 3: t.topQuarter, 6: t.topHalf, 12: t.topYear })[span];
