export type PeriodMode = "day" | "week" | "month";

export interface PeriodRange {
  dateFrom: string;
  dateTo: string;
  label: string;
}

export interface IsoWeekOption extends PeriodRange {
  isoYear: number;
  isoWeek: number;
  optionLabel: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatUtcDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function parseIsoDateUtc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function getDayRange(isoDate: string): PeriodRange {
  return {
    dateFrom: isoDate,
    dateTo: isoDate,
    label: isoDate,
  };
}

export function getDaySpan(dateFrom: string, dateTo: string): number {
  const from = dateFrom <= dateTo ? dateFrom : dateTo;
  const to = dateFrom <= dateTo ? dateTo : dateFrom;
  const start = parseIsoDateUtc(from);
  const end = parseIsoDateUtc(to);
  return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
}

export function getCustomDateRange(dateFrom: string, dateTo: string): PeriodRange {
  const from = dateFrom <= dateTo ? dateFrom : dateTo;
  const to = dateFrom <= dateTo ? dateTo : dateFrom;
  if (from === to) {
    return {
      dateFrom: from,
      dateTo: to,
      label: from,
    };
  }
  const days = getDaySpan(from, to);
  return {
    dateFrom: from,
    dateTo: to,
    label: `${from} 〜 ${to}（${days}日間）`,
  };
}

export function getIsoWeekOfDate(date: Date): { isoYear: number; isoWeek: number } {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum); // Nearest Thursday determines ISO year
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { isoYear, isoWeek };
}

export function getIsoWeekCount(isoYear: number): number {
  // Dec 28 is always in the last ISO week of its year
  const dec28 = new Date(Date.UTC(isoYear, 11, 28));
  const dayNum = dec28.getUTCDay() || 7;
  dec28.setUTCDate(dec28.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  return Math.ceil(((dec28.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function getIsoWeekRange(isoYear: number, isoWeek: number): IsoWeekOption {
  // Jan 4 is always in ISO week 1
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7; // Mon=1 .. Sun=7
  const week1Monday = new Date(jan4.getTime());
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));

  const monday = new Date(week1Monday.getTime());
  monday.setUTCDate(week1Monday.getUTCDate() + (isoWeek - 1) * 7);

  const sunday = new Date(monday.getTime());
  sunday.setUTCDate(monday.getUTCDate() + 6);

  const dateFrom = formatUtcDate(monday);
  const dateTo = formatUtcDate(sunday);
  return {
    isoYear,
    isoWeek,
    dateFrom,
    dateTo,
    label: `${isoYear}年 第${isoWeek}週（${dateFrom} 〜 ${dateTo}）`,
    optionLabel: `第${isoWeek}週（${dateFrom} 〜 ${dateTo}）`,
  };
}

export function getIsoWeeksInYear(isoYear: number): IsoWeekOption[] {
  const count = getIsoWeekCount(isoYear);
  const weeks: IsoWeekOption[] = [];
  for (let w = 1; w <= count; w += 1) {
    weeks.push(getIsoWeekRange(isoYear, w));
  }
  return weeks;
}

export function getMonthRange(year: number, month: number): PeriodRange {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));
  const dateFrom = formatUtcDate(firstDay);
  const dateTo = formatUtcDate(lastDay);
  return {
    dateFrom,
    dateTo,
    label: `${year}年${month}月（${dateFrom} 〜 ${dateTo}）`,
  };
}

export function shiftDay(isoDate: string, deltaDays: number): string {
  const d = parseIsoDateUtc(isoDate);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatUtcDate(d);
}

export function shiftDateRange(
  dateFrom: string,
  dateTo: string,
  deltaPeriods: number,
): { dateFrom: string; dateTo: string } {
  const from = dateFrom <= dateTo ? dateFrom : dateTo;
  const to = dateFrom <= dateTo ? dateTo : dateFrom;
  const deltaDays = deltaPeriods * getDaySpan(from, to);
  return {
    dateFrom: shiftDay(from, deltaDays),
    dateTo: shiftDay(to, deltaDays),
  };
}

export function shiftIsoWeek(
  isoYear: number,
  isoWeek: number,
  deltaWeeks: number,
): { isoYear: number; isoWeek: number } {
  const current = getIsoWeekRange(isoYear, isoWeek);
  const shiftedMonday = parseIsoDateUtc(current.dateFrom);
  shiftedMonday.setUTCDate(shiftedMonday.getUTCDate() + deltaWeeks * 7);
  // Use Thursday of that week to determine ISO year/week safely
  const thursday = new Date(shiftedMonday.getTime());
  thursday.setUTCDate(shiftedMonday.getUTCDate() + 3);
  const nextYear = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(nextYear, 0, 1));
  const nextWeek = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { isoYear: nextYear, isoWeek: nextWeek };
}

export function shiftMonth(
  year: number,
  month: number,
  deltaMonths: number,
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}
