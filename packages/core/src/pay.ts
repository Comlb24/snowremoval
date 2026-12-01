import { DEFAULT_TIME_ZONE, localDate } from './time';

/** Default first day of the 2-week pay cycle (a Monday). Override with PAY_PERIOD_START. */
export const DEFAULT_PAY_PERIOD_START = '2026-11-23';
export const PAY_PERIOD_DAYS = 14;

const DAY_MS = 86_400_000;
const toDay = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Add days to a "YYYY-MM-DD" date. */
export function addDays(date: string, days: number): string {
  return fromDay(toDay(date) + days * DAY_MS);
}

/** The 2-week pay period that contains `date`. Periods repeat every 14 days from `anchor`. */
export function payPeriodFor(date: string, anchor: string = DEFAULT_PAY_PERIOD_START): { start: string; end: string } {
  const offset = Math.floor((toDay(date) - toDay(anchor)) / DAY_MS);
  const start = addDays(anchor, Math.floor(offset / PAY_PERIOD_DAYS) * PAY_PERIOD_DAYS);
  return { start, end: addDays(start, PAY_PERIOD_DAYS - 1) };
}

export interface WorkBlock {
  id: string;
  startedAt: string;
  endedAt: string | null;
  [extra: string]: unknown;
}

export interface PayRate {
  effectiveFrom: string;
  hourlyRate: number;
}

/** The rate in force on a date: the latest rate that started on or before it. */
export function rateOn(rates: PayRate[], date: string): number | null {
  let best: PayRate | null = null;
  for (const r of rates) if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best ? best.hourlyRate : null;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Hours and pay for one driver over a pay period.
 * A block counts on the local day it started. Open blocks (no end yet) count as 0 hours.
 * Hours are rounded to 2 decimals per day; pay is those hours × the rate in force on that day. Days with no rate have no pay (shown as missing).
 */
export function summarizePay<B extends WorkBlock>(blocks: B[], rates: PayRate[], period: { start: string; end: string }, tz: string = DEFAULT_TIME_ZONE) {
  const days = [];
  let minutes = 0, hours = 0, pay = 0, missingEnds = 0, missingRate = false;
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) {
    const dayBlocks = blocks
      .filter((b) => localDate(b.startedAt, tz) === d)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .map((b) => ({ ...b, minutes: b.endedAt ? Math.max(0, (Date.parse(b.endedAt) - Date.parse(b.startedAt)) / 60_000) : 0 }));
    const dayMinutes = dayBlocks.reduce((t, b) => t + b.minutes, 0);
    const rate = rateOn(rates, d);
    // Pay uses the hours shown (2 decimals), so hours × rate always matches the pay on screen.
    const dayHours = cents(dayMinutes / 60);
    const dayPay = rate == null ? null : cents(dayHours * rate);
    if (dayMinutes > 0 && rate == null) missingRate = true;
    missingEnds += dayBlocks.filter((b) => !b.endedAt).length;
    minutes += dayMinutes;
    hours += dayHours;
    pay += dayPay ?? 0;
    days.push({ date: d, blocks: dayBlocks, minutes: dayMinutes, hours: dayHours, rate, pay: dayPay });
  }
  return { period, days, totals: { minutes, hours: cents(hours), pay: cents(pay), missingEnds, missingRate } };
}
