import Link from 'next/link';
import { myRoutes } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { Status } from '@/components/ui';
import { day, t } from '@/lib/format';
import { logoutAction } from '../login/actions';
import { Panel } from './shared';

export const dynamic = 'force-dynamic';

export default async function DriverRoutesPage() {
  const u = await requirePageRole('driver');
  const routes = await myRoutes(u);
  return (
    <main className="mx-auto min-h-screen max-w-lg bg-slate-100 px-4 py-6">
      <meta httpEquiv="refresh" content="120" />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">My routes</h1>
        <form action={logoutAction}><button className="py-1 text-base text-sky-700">Sign out</button></form>
      </div>
      <p className="mb-3 text-base text-slate-600">Hi {u.fullName}</p>
      {routes.length === 0 && <Panel><p className="text-lg">No routes assigned to you right now.</p></Panel>}
      {routes.map((r: any) => {
        const mail = r.kind === 'mailboxes';
        return (
          <Link key={r.id} href={`/driver/route/${r.id}`} className="block">
            <Panel className="active:bg-slate-50">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xl font-bold">{day(r.service_date)}</span>
                <Status status={r.status} />
              </div>
              {mail || r.name ? <p className="mb-1 text-lg font-bold">{mail ? '📮 ' : ''}{r.name || 'Mailboxes'}</p> : null}
              <p className="text-base text-slate-600">
                Start {t(r.planned_start)} · {r.done_count} of {r.stop_count} {mail ? 'mailboxes' : 'stops'} done
              </p>
            </Panel>
          </Link>
        );
      })}
      <p className="mt-6 text-center text-sm text-slate-500">Have the TruHome Care phone app? It keeps working without signal.</p>
    </main>
  );
}
