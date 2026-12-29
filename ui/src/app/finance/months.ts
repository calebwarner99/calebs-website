/** Months are text such as "2026-01", so that comparing them as text puts them in order. */
export interface MonthRange {
  startMonth: string;
  endMonth: string;
}

/** Years have four digits: a year being typed passes through ones such as 0002. */
export function isMonth(text: string): boolean {
  return /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(text);
}

/** The month it is now, in the device's time zone. */
export function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** How many months there are, with the first and the last. */
export function countMonths({ startMonth, endMonth }: MonthRange): number {
  const [start, end] = [startMonth, endMonth].map((month) => {
    const [year, number] = month.split('-').map(Number);
    return year * 12 + number;
  });
  return end - start + 1;
}

export function defaultName({ startMonth, endMonth }: MonthRange): string {
  return `Review ${startMonth} to ${endMonth}`;
}
