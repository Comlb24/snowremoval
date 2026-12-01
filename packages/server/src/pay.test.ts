import { beforeAll, describe, expect, it } from 'vitest';
import { localDate, zonedToUtc } from '@snow/core';
import {
  setConfig, loadConfig, useMemoryDb, asSystem, asUser, seedDemoData, DEMO,
  startShift, endShift, setDriverRate, deleteDriverRate, driverPay, editShiftBlock, deleteShiftBlock, listDrivers, currentPayPeriod,
  type SessionUser,
} from './index';

const admin: SessionUser = { id: DEMO.admin, role: 'admin' };
const dana: SessionUser = { id: DEMO.driver1, role: 'driver' };
const TZ = 'America/Moncton';
let todayRoute = '';
const blocks = () => asSystem((tx) => tx.query<any>('select * from shift_blocks where driver_id = $1 order by started_at', [DEMO.driver1]));

beforeAll(async () => {
  setConfig(loadConfig({ APP_ENV: 'test', PAY_PERIOD_START: '2026-11-23', LOCAL_STORAGE_DIR: `/tmp/snow-test-pay-${process.pid}` } as any));
  await useMemoryDb();
  ({ todayRoute } = await seedDemoData());
}, 60_000);

describe('shift work blocks', () => {
  it('each Start/End pair is its own block, so breaks do not count', async () => {
    await startShift(dana, todayRoute);
    expect(await blocks()).toHaveLength(1);
    await startShift(dana, todayRoute); // tapping Start again while working changes nothing
    expect(await blocks()).toHaveLength(1);
    await endShift(dana, todayRoute);
    const [first] = await blocks();
    expect(first.ended_at).not.toBeNull();
    await endShift(dana, todayRoute); // tapping End again does not move the end time
    expect((await blocks())[0].ended_at).toEqual(first.ended_at);
    await startShift(dana, todayRoute); // back from a break
    const b = await blocks();
    expect(b).toHaveLength(2);
    expect(b[1].ended_at).toBeNull();
    await endShift(dana, todayRoute);
    expect((await blocks()).every((x: any) => x.ended_at)).toBe(true);
  });

  it('drivers cannot read blocks or rates', async () => {
    expect(await asUser(dana, (tx) => tx.query('select * from shift_blocks'))).toHaveLength(0);
    await expect(setDriverRate(dana, { driverId: DEMO.driver1, hourlyRate: 99, effectiveFrom: '2026-11-01' })).rejects.toThrow(/access/);
  });
});

describe('driver pay', () => {
  it('adds daily hours and pay for the 2-week period, and lets an admin fix times', async () => {
    // Put the two blocks at known times: Nov 24, 5:00–9:45 a.m. and 11:00 a.m.–12:30 p.m.
    const [a, b] = await blocks();
    await asSystem((tx) => tx.query('update shift_blocks set started_at = $2, ended_at = $3 where id = $1', [a.id, zonedToUtc('2026-11-24', '05:00', TZ), zonedToUtc('2026-11-24', '09:45', TZ)]));
    await asSystem((tx) => tx.query('update shift_blocks set started_at = $2, ended_at = null where id = $1', [b.id, zonedToUtc('2026-11-24', '11:00', TZ)]));

    await setDriverRate(admin, { driverId: DEMO.driver1, hourlyRate: '20', effectiveFrom: '2026-11-01' });
    await setDriverRate(admin, { driverId: DEMO.driver1, hourlyRate: '22.5', effectiveFrom: '2026-11-01' }); // same date replaces
    let pay = (await driverPay(admin, DEMO.driver1, '2026-11-30'))!;
    expect(pay.period).toEqual({ start: '2026-11-23', end: '2026-12-06' });
    expect(pay.rates).toHaveLength(1);
    expect(pay.totals).toMatchObject({ hours: 4.75, pay: 106.88, missingEnds: 1, missingRate: false });
    expect(pay.prev).toBe('2026-11-09');
    expect(pay.next).toBe('2026-12-07');

    // Fix the missing end time.
    await editShiftBlock(admin, { blockId: b.id, startDate: '2026-11-24', startTime: '11:00', endDate: '2026-11-24', endTime: '12:30' });
    pay = (await driverPay(admin, DEMO.driver1, '2026-11-24'))!;
    expect(pay.totals).toMatchObject({ hours: 6.25, pay: 140.63, missingEnds: 0 });
    expect(pay.edits[0]).toMatchObject({ action: 'edit' });
    const [sh] = await asSystem((tx) => tx.query<any>('select * from shifts where route_id = $1', [todayRoute]));
    expect(new Date(sh.started_at).toISOString()).toBe(zonedToUtc('2026-11-24', '05:00', TZ).toISOString());
    expect(new Date(sh.ended_at).toISOString()).toBe(zonedToUtc('2026-11-24', '12:30', TZ).toISOString());

    // Bad edits are refused.
    await expect(editShiftBlock(admin, { blockId: b.id, startDate: '2026-11-24', startTime: '12:00', endDate: '2026-11-24', endTime: '11:00' })).rejects.toThrow(/after the start/);
    await expect(editShiftBlock(admin, { blockId: b.id, startDate: '2026-11-24', startTime: '09:00', endDate: '2026-11-24', endTime: '12:30' })).rejects.toThrow(/overlap/);

    // Removing a block takes its hours out.
    await deleteShiftBlock(admin, b.id);
    pay = (await driverPay(admin, DEMO.driver1, '2026-11-24'))!;
    expect(pay.totals.hours).toBe(4.75);
    expect(pay.edits[0]).toMatchObject({ action: 'delete' });

    // Without a rate the hours still show, with a warning.
    await deleteDriverRate(admin, pay.rates[0].id);
    pay = (await driverPay(admin, DEMO.driver1, '2026-11-24'))!;
    expect(pay.totals).toMatchObject({ hours: 4.75, pay: 0, missingRate: true });
  });

  it('the Drivers list shows this period hours and the rate', async () => {
    await setDriverRate(admin, { driverId: DEMO.driver1, hourlyRate: 21, effectiveFrom: '2026-01-01' });
    const [blk] = await blocks();
    const period = currentPayPeriod();
    await asSystem((tx) => tx.query('update shift_blocks set started_at = $2, ended_at = $3 where id = $1', [blk.id, zonedToUtc(period.start, '06:00', TZ), zonedToUtc(period.start, '08:30', TZ)]));
    const dana = (await listDrivers(admin)).find((d: any) => d.id === DEMO.driver1);
    expect(dana).toMatchObject({ period_hours: 2.5, hourly_rate: 21 });
    expect(localDate(new Date(), TZ) >= period.start).toBe(true);
  });
});
