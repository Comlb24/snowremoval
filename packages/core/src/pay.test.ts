import { describe, expect, it } from 'vitest';
import { addDays, payPeriodFor, rateOn, summarizePay } from './index';

describe('pay periods', () => {
  it('repeats every 14 days from the start date', () => {
    expect(payPeriodFor('2026-11-23', '2026-11-23')).toEqual({ start: '2026-11-23', end: '2026-12-06' });
    expect(payPeriodFor('2026-12-06', '2026-11-23')).toEqual({ start: '2026-11-23', end: '2026-12-06' });
    expect(payPeriodFor('2026-12-07', '2026-11-23')).toEqual({ start: '2026-12-07', end: '2026-12-20' });
    // Dates before the start date fall in earlier periods.
    expect(payPeriodFor('2026-11-22', '2026-11-23')).toEqual({ start: '2026-11-09', end: '2026-11-22' });
    // Across a year end.
    expect(payPeriodFor('2027-01-01', '2026-11-23')).toEqual({ start: '2026-12-21', end: '2027-01-03' });
  });

  it('adds days across months', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });
});

describe('rates', () => {
  const rates = [{ effectiveFrom: '2026-11-01', hourlyRate: 20 }, { effectiveFrom: '2026-11-26', hourlyRate: 22 }];
  it('uses the latest rate that started on or before the day', () => {
    expect(rateOn(rates, '2026-10-31')).toBeNull();
    expect(rateOn(rates, '2026-11-25')).toBe(20);
    expect(rateOn(rates, '2026-11-26')).toBe(22);
  });
});

describe('summarizePay', () => {
  const period = { start: '2026-11-23', end: '2026-12-06' };
  // Moncton is UTC-4 in late November.
  const blocks = [
    { id: 'a', startedAt: '2026-11-24T09:00:00Z', endedAt: '2026-11-24T13:45:00Z' }, // 5:00–9:45 a.m. = 4.75 h
    { id: 'b', startedAt: '2026-11-24T15:00:00Z', endedAt: '2026-11-24T16:30:00Z' }, // second block same day = 1.5 h
    { id: 'c', startedAt: '2026-11-25T03:30:00Z', endedAt: '2026-11-25T05:30:00Z' }, // 11:30 p.m. on Nov 24, past midnight = 2 h
    { id: 'd', startedAt: '2026-11-26T10:00:00Z', endedAt: '2026-11-26T14:00:00Z' }, // 4 h at the new rate
    { id: 'e', startedAt: '2026-11-27T10:00:00Z', endedAt: null }, // missing end
    { id: 'f', startedAt: '2026-12-07T10:00:00Z', endedAt: '2026-12-07T12:00:00Z' }, // next period
  ];
  const rates = [{ effectiveFrom: '2026-11-01', hourlyRate: 20 }, { effectiveFrom: '2026-11-26', hourlyRate: 22 }];

  it('adds hours per day, counts past-midnight work on the start day, and applies the right rate', () => {
    const s = summarizePay(blocks, rates, period, 'America/Moncton');
    expect(s.days).toHaveLength(14);
    const nov24 = s.days.find((d) => d.date === '2026-11-24')!;
    expect(nov24.blocks.map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(nov24.hours).toBe(8.25);
    expect(nov24.pay).toBe(165);
    const nov26 = s.days.find((d) => d.date === '2026-11-26')!;
    expect(nov26.pay).toBe(88);
    const nov27 = s.days.find((d) => d.date === '2026-11-27')!;
    expect(nov27.hours).toBe(0);
    expect(s.totals).toEqual({ minutes: 735, hours: 12.25, pay: 253, missingEnds: 1, missingRate: false });
  });

  it('flags hours with no rate', () => {
    const s = summarizePay(blocks, [], period, 'America/Moncton');
    expect(s.totals.pay).toBe(0);
    expect(s.totals.missingRate).toBe(true);
    expect(s.days[1].pay).toBeNull();
  });
});
