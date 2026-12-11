import type React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { config, driverPay } from '@snow/server';
import { localDate, localTime } from '@snow/core';
import { btn, Card, Field, input, Notice, PageHeader, Tag } from '@/components/ui';
import { requirePageRole } from '@/lib/session';
import { day, dt, money, t } from '@/lib/format';
import { SetPassword } from '../../set-password';
import { deleteDriverRateAction, deleteShiftBlockAction, editShiftBlockAction, setDriverRateAction } from '../../actions';

const hrs = (h: number) => h.toFixed(2);

export default async function DriverPayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ period?: string; msg?: string; error?: string }> }) {
  const user = await requirePageRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const data = await driverPay(user, id, sp.period);
  if (!data) notFound();
  const { driver, rates, currentRate, edits, days, totals, period, prev, next, isCurrent } = data;
  const tz = config().timeZone;
  const today = localDate(new Date(), tz);
  const hidden = (
    <>
      <input type="hidden" name="driverId" value={driver.id} />
      <input type="hidden" name="period" value={period.start} />
    </>
  );
  const workedDays = days.filter((d) => d.blocks.length > 0).length;

  return (
    <>
      <PageHeader
        title={driver.full_name}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <Link href="/admin/drivers" className="text-sky-700">← Drivers</Link>
            <span>·</span>
            <span>{driver.email ?? 'No sign-in'}</span>
            {!driver.active && <Tag>{driver.email ? 'Inactive' : 'Account deleted by driver'}</Tag>}
          </span>
        }
      />
      {sp.msg && <div className="mb-4"><Notice tone="success">{sp.msg}</Notice></div>}
      {sp.error && <div className="mb-4"><Notice tone="danger">{sp.error}</Notice></div>}

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={`?period=${prev}`} className={btn('secondary', 'sm')} aria-label="Previous pay period">◀</Link>
          <div className="min-w-0 text-base font-semibold text-slate-900">
            <span className="block text-xs font-medium uppercase tracking-wide text-slate-500">Pay period</span>
            {day(period.start)} – {day(period.end)}, {period.end.slice(0, 4)}
          </div>
          <Link href={`?period=${next}`} className={btn('secondary', 'sm')} aria-label="Next pay period">▶</Link>
        </div>
        {isCurrent ? <Tag tone="info">Current period</Tag> : <Link href="?" className="text-sm text-sky-700 hover:underline">Go to current period</Link>}
      </div>

      <dl className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label="Hours worked" value={hrs(totals.hours)} sub={`${workedDays} of 14 days`} />
        <Stat label="Pay" value={money(totals.pay)} sub="Before deductions" />
        <Stat label="Hourly rate now" value={currentRate ? money(currentRate.hourly_rate) : 'Not set'} />
        <Stat label="Needs fixing" value={totals.missingEnds} sub={totals.missingEnds === 1 ? 'Missing end time' : 'Missing end times'} />
      </dl>

      {totals.missingRate && <div className="mb-4"><Notice tone="warning">Some worked days have no hourly rate. Set a rate that starts on or before the first worked day.</Notice></div>}
      {totals.missingEnds > 0 && <div className="mb-4"><Notice tone="warning">Some shifts have no end time. They count as 0 hours until you fix them.</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Daily hours" className="min-w-0 lg:col-span-2">
          <ul className="divide-y divide-slate-100 text-sm">
            {days.map((d) => (
              <li key={d.date} className={`py-2 ${d.blocks.length ? '' : 'text-slate-400'}`}>
                <div className="flex items-center gap-3">
                  <span className={`w-24 shrink-0 sm:w-28 ${d.date === today ? 'font-semibold text-sky-800' : ''}`}>{day(d.date)}</span>
                  <span className="min-w-0 flex-1"><span className="hidden sm:inline">{d.blocks.length ? '' : 'No shifts'}</span></span>
                  <span className="w-16 text-right tabular-nums">{hrs(d.hours)} h</span>
                  <span className="w-20 text-right tabular-nums">{d.blocks.length ? (d.pay == null ? <span className="text-amber-700">No rate</span> : money(d.pay)) : ''}</span>
                </div>
                {d.blocks.map((b: any) => (
                  <div key={b.id} className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link href={`/admin/routes/${b.route_id}`} className="font-medium text-sky-800 hover:underline">{b.route_name || `Route for ${day(b.service_date)}`}</Link>
                      <span className="tabular-nums">{t(b.startedAt)} – {b.endedAt ? t(b.endedAt) : <span className="font-medium text-amber-700">no end time</span>}</span>
                      {b.endedAt && localDate(b.endedAt, tz) !== d.date && <span className="text-xs text-slate-500">(ends {day(b.endedAt)})</span>}
                      <span className="tabular-nums text-slate-500">{hrs(b.minutes / 60)} h</span>
                      {b.edited_at && <Tag>Edited by {b.edited_by_name ?? 'admin'}</Tag>}
                      <details className="ml-auto">
                        <summary className={`${btn(b.endedAt ? 'ghost' : 'secondary', 'sm')} cursor-pointer list-none`}>{b.endedAt ? 'Fix times' : 'Fix'}</summary>
                        <form action={editShiftBlockAction} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {hidden}
                          <input type="hidden" name="blockId" value={b.id} />
                          <Field label="Start date"><input name="startDate" type="date" required defaultValue={localDate(b.startedAt, tz)} className={input} /></Field>
                          <Field label="Start time"><input name="startTime" type="time" required defaultValue={localTime(b.startedAt, tz)} className={input} /></Field>
                          <Field label="End date"><input name="endDate" type="date" required defaultValue={localDate(b.endedAt ?? b.startedAt, tz)} className={input} /></Field>
                          <Field label="End time"><input name="endTime" type="time" required defaultValue={b.endedAt ? localTime(b.endedAt, tz) : ''} className={input} /></Field>
                          <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-4">
                            <button className={btn('primary', 'sm')}>Save times</button>
                          </div>
                        </form>
                        <form action={deleteShiftBlockAction} className="mt-2">
                          {hidden}
                          <input type="hidden" name="blockId" value={b.id} />
                          <button className={btn('danger', 'sm')}>Remove this work block</button>
                        </form>
                      </details>
                    </div>
                  </div>
                ))}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-3 border-t border-slate-200 pt-3 text-sm font-semibold">
            <span className="flex-1">Total</span>
            <span className="w-16 text-right tabular-nums">{hrs(totals.hours)} h</span>
            <span className="w-20 text-right tabular-nums">{money(totals.pay)}</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Hours come from the driver tapping Start shift and End shift. Time between End and a later Start is a break and is not counted. Work past midnight counts on the day it started.
          </p>
        </Card>

        <div className="min-w-0 space-y-4">
          {driver.email && config().authMode === 'supabase' && (
            <Card title="Sign-in">
              <p className="mb-2 text-sm text-slate-700">Signs in as {driver.email}</p>
              <SetPassword accountId={driver.id} back={`/admin/drivers/${driver.id}`} />
            </Card>
          )}
          <Card title="Hourly rate">
            <form action={setDriverRateAction} className="space-y-3">
              {hidden}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Rate ($/hour)"><input name="hourlyRate" type="number" step="0.01" min="0" required defaultValue={currentRate?.hourly_rate ?? ''} className={input} /></Field>
                <Field label="Starts on"><input name="effectiveFrom" type="date" required defaultValue={rates.length ? today : period.start} className={input} /></Field>
              </div>
              <p className="text-xs text-slate-500">Hours before this date keep the old rate. Saving a new rate for the same date replaces it.</p>
              <button className={btn()}>Save rate</button>
            </form>
            {rates.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                {rates.map((r: any) => (
                  <li key={r.id} className="flex items-center gap-2 py-2">
                    <span className="flex-1">
                      <span className="font-medium tabular-nums">{money(r.hourly_rate)}/h</span>
                      <span className="text-slate-500"> from {day(r.effective_from)}</span>
                    </span>
                    <form action={deleteDriverRateAction}>
                      {hidden}
                      <input type="hidden" name="rateId" value={r.id} />
                      <button className={btn('ghost', 'sm')} aria-label={`Remove rate from ${r.effective_from}`}>Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Time changes">
            {edits.length === 0 ? (
              <p className="text-sm text-slate-500">No changes yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {edits.map((e: any, i: number) => (
                  <li key={i}>
                    <div className="font-medium">{e.action === 'delete' ? 'Removed' : 'Changed'} by {e.changed_by_name ?? 'admin'}</div>
                    <div className="text-slate-500">
                      {day(e.old_started_at)}: {t(e.old_started_at)} – {e.old_ended_at ? t(e.old_ended_at) : 'no end'}
                      {e.action === 'edit' && <> → {t(e.new_started_at)} – {t(e.new_ended_at)}</>}
                    </div>
                    <div className="text-xs text-slate-400">{dt(e.changed_at)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</dd>
      {sub && <dd className="text-xs text-slate-500">{sub}</dd>}
    </div>
  );
}
