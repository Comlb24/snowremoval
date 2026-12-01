import { localDate, payPeriodFor, PAY_PERIOD_DAYS, addDays, summarizePay, zonedToUtc } from '@snow/core';
import { z } from 'zod';
import { asUser, type SessionUser, type Tx } from '../db';
import { config } from '../env';
import { requireRole } from '../auth';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const timeStr = z.string().regex(/^\d{2}:\d{2}$/, 'Enter a time');
const iso = (d: Date | string | null) => (d == null ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/** The pay period that contains `date` (default: today). */
export function currentPayPeriod(date?: string) {
  const c = config();
  return payPeriodFor(date ?? localDate(new Date(), c.timeZone), c.payPeriodStart);
}

/** UTC range [from, to) covering the local days of a period. */
function periodRange(period: { start: string; end: string }) {
  const tz = config().timeZone;
  return { from: zonedToUtc(period.start, '00:00', tz), to: zonedToUtc(addDays(period.end, 1), '00:00', tz) };
}

/** Worked hours per driver in the current pay period (closed blocks only). */
export async function driverPeriodHours(tx: Tx): Promise<Map<string, number>> {
  const { from, to } = periodRange(currentPayPeriod());
  const rows = await tx.query<{ driver_id: string; minutes: number }>(
    `select driver_id, coalesce(sum(extract(epoch from (ended_at - started_at)) / 60), 0)::float8 as minutes
       from shift_blocks where started_at >= $1 and started_at < $2 and ended_at is not null group by driver_id`,
    [from.toISOString(), to.toISOString()],
  );
  return new Map(rows.map((r) => [r.driver_id, Math.round((r.minutes / 60) * 100) / 100]));
}

/** Hours and pay for one driver in the pay period that contains `date`. */
export async function driverPay(user: SessionUser, driverId: string, date?: string) {
  requireRole(user, 'admin');
  const c = config();
  const period = currentPayPeriod(date && dateStr.safeParse(date).success ? date : undefined);
  const { from, to } = periodRange(period);
  return asUser(user, async (tx) => {
    const [driver] = await tx.query<any>(`select id, full_name, email, active from profiles where id = $1 and role = 'driver'`, [driverId]);
    if (!driver) return null;
    const rates = await tx.query<any>(
      `select r.id, r.hourly_rate::float8 as hourly_rate, r.effective_from::text as effective_from, r.created_at, p.full_name as created_by_name
         from driver_pay_rates r left join profiles p on p.id = r.created_by where r.driver_id = $1 order by r.effective_from desc`,
      [driverId],
    );
    const blocks = await tx.query<any>(
      `select b.id, b.started_at, b.ended_at, b.edited_at, ep.full_name as edited_by_name, r.id as route_id, r.name as route_name, r.service_date::text as service_date
         from shift_blocks b join shifts sh on sh.id = b.shift_id join routes r on r.id = sh.route_id
         left join profiles ep on ep.id = b.edited_by
        where b.driver_id = $1 and b.started_at >= $2 and b.started_at < $3 order by b.started_at`,
      [driverId, from.toISOString(), to.toISOString()],
    );
    const edits = await tx.query<any>(
      `select e.action, e.old_started_at, e.old_ended_at, e.new_started_at, e.new_ended_at, e.changed_at, p.full_name as changed_by_name
         from shift_block_edits e left join profiles p on p.id = e.changed_by where e.driver_id = $1 order by e.changed_at desc limit 20`,
      [driverId],
    );
    const summary = summarizePay(
      blocks.map((b) => ({ ...b, startedAt: iso(b.started_at)!, endedAt: iso(b.ended_at) })),
      rates.map((r) => ({ effectiveFrom: r.effective_from, hourlyRate: r.hourly_rate })),
      period,
      c.timeZone,
    );
    const today = localDate(new Date(), c.timeZone);
    return {
      driver,
      rates,
      currentRate: rates.find((r) => r.effective_from <= today) ?? null,
      edits,
      ...summary,
      prev: addDays(period.start, -PAY_PERIOD_DAYS),
      next: addDays(period.start, PAY_PERIOD_DAYS),
      isCurrent: period.start <= today && today <= period.end,
    };
  });
}

const rateInput = z.object({
  driverId: z.uuid(),
  hourlyRate: z.coerce.number({ error: 'Enter an hourly rate' }).min(0, 'Rate cannot be negative').max(1000, 'Rate looks too high'),
  effectiveFrom: dateStr,
});

/** Set a driver's hourly rate from a date. Saving again for the same date replaces that rate. */
export async function setDriverRate(user: SessionUser, raw: unknown) {
  requireRole(user, 'admin');
  const r = rateInput.parse(raw);
  await asUser(user, async (tx) => {
    const [d] = await tx.query(`select 1 from profiles where id = $1 and role = 'driver'`, [r.driverId]);
    if (!d) throw new Error('Driver not found');
    await tx.query(
      `insert into driver_pay_rates (driver_id, hourly_rate, effective_from, created_by) values ($1, $2, $3, $4)
       on conflict (driver_id, effective_from) do update set hourly_rate = excluded.hourly_rate, created_by = excluded.created_by, created_at = now()`,
      [r.driverId, Math.round(r.hourlyRate * 100) / 100, r.effectiveFrom, user.id],
    );
  });
}

export async function deleteDriverRate(user: SessionUser, rateId: string) {
  requireRole(user, 'admin');
  await asUser(user, (tx) => tx.query('delete from driver_pay_rates where id = $1', [rateId]));
}

const blockInput = z.object({
  blockId: z.uuid(),
  startDate: dateStr,
  startTime: timeStr,
  endDate: dateStr,
  endTime: timeStr,
});

/** Keep the shifts summary row (first start, last end) in step with its blocks. */
async function syncShift(tx: Tx, shiftId: string) {
  await tx.query(
    `update shifts sh set
        started_at = coalesce((select min(started_at) from shift_blocks where shift_id = sh.id), sh.started_at),
        ended_at = case when exists (select 1 from shift_blocks where shift_id = sh.id and ended_at is null) then null
                        else coalesce((select max(ended_at) from shift_blocks where shift_id = sh.id), sh.ended_at) end
      where sh.id = $1`,
    [shiftId],
  );
}

/** Admin fix for a work block's start and end time (local date + time). Every change is recorded. */
export async function editShiftBlock(user: SessionUser, raw: unknown) {
  requireRole(user, 'admin');
  const b = blockInput.parse(raw);
  const tz = config().timeZone;
  const start = zonedToUtc(b.startDate, b.startTime, tz);
  const end = zonedToUtc(b.endDate, b.endTime, tz);
  if (end <= start) throw new Error('End time must be after the start time');
  if (end.getTime() - start.getTime() > 24 * 3_600_000) throw new Error('A work block cannot be longer than 24 hours');
  if (end.getTime() > Date.now() + 5 * 60_000) throw new Error('End time cannot be in the future');
  await asUser(user, async (tx) => {
    const [old] = await tx.query<any>('select * from shift_blocks where id = $1', [b.blockId]);
    if (!old) throw new Error('Work block not found');
    const [overlap] = await tx.query(
      `select 1 from shift_blocks where driver_id = $1 and id <> $2 and started_at < $4 and coalesce(ended_at, 'infinity') > $3`,
      [old.driver_id, b.blockId, start.toISOString(), end.toISOString()],
    );
    if (overlap) throw new Error('These times overlap another work block for this driver');
    await tx.query('update shift_blocks set started_at = $2, ended_at = $3, edited_by = $4, edited_at = now() where id = $1', [b.blockId, start.toISOString(), end.toISOString(), user.id]);
    await tx.query(
      `insert into shift_block_edits (block_id, driver_id, action, old_started_at, old_ended_at, new_started_at, new_ended_at, changed_by)
       values ($1, $2, 'edit', $3, $4, $5, $6, $7)`,
      [b.blockId, old.driver_id, old.started_at, old.ended_at, start.toISOString(), end.toISOString(), user.id],
    );
    await syncShift(tx, old.shift_id);
  });
}

/** Remove a work block that should not count (for example, started by mistake). Recorded like an edit. */
export async function deleteShiftBlock(user: SessionUser, blockId: string) {
  requireRole(user, 'admin');
  await asUser(user, async (tx) => {
    const [old] = await tx.query<any>('select * from shift_blocks where id = $1', [blockId]);
    if (!old) throw new Error('Work block not found');
    await tx.query(
      `insert into shift_block_edits (block_id, driver_id, action, old_started_at, old_ended_at, changed_by) values ($1, $2, 'delete', $3, $4, $5)`,
      [blockId, old.driver_id, old.started_at, old.ended_at, user.id],
    );
    await tx.query('delete from shift_blocks where id = $1', [blockId]);
    await syncShift(tx, old.shift_id);
  });
}
