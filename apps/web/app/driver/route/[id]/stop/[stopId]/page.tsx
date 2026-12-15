import { notFound } from 'next/navigation';
import { equipmentText } from '@snow/core';
import { driverRoute } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { Status } from '@/components/ui';
import { t, win } from '@/lib/format';
import { BackLink, Panel, isDone, isMailbox, mailboxWhere, stopTitle, type WebStop } from '../../../../shared';
import { CallClient, Navigate, OnMyWay, StopActions } from './stop-actions';

export const dynamic = 'force-dynamic';

export default async function DriverStopPage({ params }: { params: Promise<{ id: string; stopId: string }> }) {
  const u = await requirePageRole('driver');
  const { id, stopId } = await params;
  const data = await driverRoute(u, id).catch(() => null);
  const stop = (data?.stops as WebStop[] | undefined)?.find((s) => s.id === stopId);
  if (!data || !stop) notFound();
  const mail = isMailbox(stop);
  const closed = isDone(stop);
  const editable = data.route.status !== 'completed' && data.route.status !== 'cancelled';
  const dest = stop.lat != null && stop.lng != null ? `${stop.lat},${stop.lng}` : mail ? mailboxWhere(stop) : stop.address;

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-slate-100 px-4 py-6 pb-12">
      <BackLink href={`/driver/route/${id}`}>Route</BackLink>
      <p className="mb-2 text-base font-semibold text-slate-600">{mail ? `Mailbox · stop #${stop.position}` : `Stop #${stop.position}`}</p>

      <Panel>
        <Status status={stop.status} />
        <h1 className="mt-2.5 text-2xl font-extrabold">{stopTitle(stop)}</h1>
        {mail && <p className="mt-0.5 text-xl font-semibold">{mailboxWhere(stop)}</p>}
        <p className="mt-1 text-lg text-slate-600">{mail ? 'Canada Post' : stop.client_name}</p>
        <p className="mt-1 text-base text-slate-600">
          {closed ? `Done at ${t(stop.finished_at)}` : mail ? `Est. arrival ${t(stop.est_arrival)}` : `Est. arrival ${t(stop.est_arrival)} · client window ${win(stop.window_start, stop.window_end)}`}
        </p>
        <div className="mt-3.5 space-y-2.5">
          <Navigate dest={dest} mail={mail} />
          {!mail && !closed && editable && <OnMyWay stopId={stop.id} clientName={stop.client_name} address={stop.address} sentAt={stop.on_my_way_at ? t(stop.on_my_way_at) : null} />}
        </div>
      </Panel>

      <Panel>
        {!mail && (
          <>
            <p className="mb-1.5 text-sm font-bold text-slate-600">RECOMMENDED EQUIPMENT</p>
            <p className="mb-3.5 text-lg">{stop.equipment?.length ? equipmentText(stop.equipment) : 'Not specified.'}</p>
          </>
        )}
        <p className="mb-1.5 text-sm font-bold text-slate-600">DRIVER NOTES</p>
        <p className="whitespace-pre-line text-lg">{stop.instructions || 'No special instructions.'}</p>
      </Panel>

      {editable && <StopActions routeId={id} stopId={stop.id} status={stop.status} mail={mail} photoCount={stop.photo_count} savedNote={stop.note} />}
      {!mail && <CallClient stopId={stop.id} />}
    </main>
  );
}
