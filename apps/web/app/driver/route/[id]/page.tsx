import Link from 'next/link';
import { notFound } from 'next/navigation';
import { equipmentText } from '@snow/core';
import { driverRoute } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { Notice, Status } from '@/components/ui';
import { day, t, win } from '@/lib/format';
import { BackLink, Panel, isDone, isMailbox, mailboxWhere, stopTitle, type WebStop } from '../../shared';
import { ShiftButton } from './shift-buttons';

export const dynamic = 'force-dynamic';

type Filter = 'todo' | 'done' | 'all';
const FILTERS: [Filter, string][] = [['todo', 'To do'], ['done', 'Done'], ['all', 'All']];

export default async function DriverRoutePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const u = await requirePageRole('driver');
  const { id } = await params;
  const { show } = await searchParams;
  const filter: Filter = show === 'done' || show === 'all' ? show : 'todo';
  const data = await driverRoute(u, id).catch(() => null);
  if (!data) notFound();
  const route = data.route;
  const stops = data.stops as WebStop[];
  const mail = route.kind === 'mailboxes';
  const unit = mail ? 'mailboxes' : 'stops';
  const done = stops.filter(isDone).length;
  const current = stops.find((s) => s.status === 'in_progress') ?? stops.find((s) => s.status === 'pending');
  const shiftOn = !!route.shift_started_at && !route.shift_ended_at;
  const listed = stops.map((s, i) => ({ s, n: i + 1 })).filter(({ s }) => filter === 'all' || (filter === 'done') === isDone(s));
  const stopHref = (s: WebStop) => `/driver/route/${id}/stop/${s.id}`;

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-slate-100 px-4 py-6">
      <meta httpEquiv="refresh" content="120" />
      <BackLink href="/driver">My routes</BackLink>
      <h1 className="text-2xl font-bold text-slate-900">{mail ? '📮 ' : ''}{day(route.service_date)}</h1>
      {route.name ? <p className="mb-3 text-xl font-extrabold">{mail ? '📮 ' : ''}{route.name}</p> : <div className="mb-3" />}
      {route.status === 'paused' && <div className="mb-3"><Notice tone="warning">‖ The office paused this route.</Notice></div>}

      <Panel>
        <p className="text-base text-slate-600">Progress</p>
        <p className="text-3xl font-extrabold">{done} of {stops.length} {mail ? 'mailboxes ' : ''}done</p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-emerald-700" style={{ width: `${stops.length ? (done / stops.length) * 100 : 0}%` }} />
        </div>
        <div className="mt-4">
          {!route.shift_started_at && <ShiftButton routeId={id} action="start" plannedStart={t(route.planned_start)} />}
          {shiftOn && !current && <ShiftButton routeId={id} action="end" />}
          {shiftOn && <p className="text-base text-slate-600">Shift started at {t(route.shift_started_at)}</p>}
          {route.shift_ended_at && <p className="text-base text-slate-600">Shift finished at {t(route.shift_ended_at)}</p>}
        </div>
      </Panel>

      {current && (
        <Link href={stopHref(current)} className="block" aria-label={`Next stop ${isMailbox(current) ? `mailbox ${current.site_id}` : current.address}`}>
          <Panel className="border-2 border-sky-700 active:bg-sky-50">
            <p className="text-sm font-bold text-sky-700">{current.status === 'in_progress' ? 'CURRENT STOP' : 'NEXT STOP'} · #{stops.indexOf(current) + 1}</p>
            <p className="mt-1 text-2xl font-extrabold">{stopTitle(current)}</p>
            {isMailbox(current) && <p className="mt-0.5 text-lg font-semibold">{mailboxWhere(current)}</p>}
            <p className="mt-1 text-base text-slate-600">{isMailbox(current) ? 'Canada Post' : current.client_name} · est. {t(current.est_arrival)}</p>
            {current.equipment?.length ? <p className="mt-2 text-base font-bold">🚜 {equipmentText(current.equipment)}</p> : null}
            {current.instructions ? <p className="mt-2 line-clamp-2 text-base">📝 {current.instructions}</p> : null}
            <p className="mt-2.5 text-lg font-bold text-sky-700">Open stop ›</p>
          </Panel>
        </Link>
      )}
      {!current && stops.length > 0 && (
        <div className="mb-3"><Notice tone="success">✓ All stops are done.{shiftOn ? ' Tap “Finish shift”.' : ''}</Notice></div>
      )}

      <div className="my-2 flex items-center justify-between">
        <h2 className="text-lg font-bold">{mail ? 'Mailboxes' : 'Stops'}</h2>
        <nav className="flex rounded-xl bg-slate-200 p-1" aria-label="Show stops">
          {FILTERS.map(([v, l]) => {
            const n = v === 'all' ? stops.length : stops.filter((s) => (v === 'done') === isDone(s)).length;
            const on = filter === v;
            return (
              <Link key={v} href={`/driver/route/${id}${v === 'todo' ? '' : `?show=${v}`}`} replace scroll={false} aria-current={on ? 'page' : undefined}
                className={`rounded-lg px-3 py-1.5 text-base ${on ? 'bg-white font-bold text-slate-900 shadow-sm' : 'text-slate-600'}`}>
                {l} {n}
              </Link>
            );
          })}
        </nav>
      </div>
      {listed.length === 0 && <p className="mb-3 text-base text-slate-600">{filter === 'done' ? `No ${unit} done yet.` : `No ${unit} left.`}</p>}
      {listed.map(({ s, n }) => (
        <Link key={s.id} href={stopHref(s)} className="block">
          <Panel className="flex items-center gap-3 py-3 active:bg-slate-50">
            <span className="min-w-7 text-xl font-extrabold text-slate-500">{n}</span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold">{stopTitle(s)}</p>
              {isMailbox(s) && <p className="text-base">{s.address}</p>}
              <p className="text-base text-slate-600">
                {isDone(s) ? `Done ${t(s.finished_at)}` : isMailbox(s) ? `Est. ${t(s.est_arrival)}` : `Est. ${t(s.est_arrival)} · window ${win(s.window_start, s.window_end)}`}
              </p>
            </div>
            <Status status={s.status} />
          </Panel>
        </Link>
      ))}
    </main>
  );
}
