import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getRouteGroup } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { btn, Card, Notice, PageHeader, Progress, Status, Tag } from '@/components/ui';
import { day, t } from '@/lib/format';
import { publishGroupAction } from '../../../mailboxes/actions';

const hours = (m: number) => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`;

export default async function RouteGroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const user = await requirePageRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const routes = await getRouteGroup(user, id);
  if (!routes) notFound();
  const live = routes.filter((r: any) => r.status !== 'cancelled');
  const total = live.reduce((a: number, r: any) => a + r.stop_count, 0);
  const done = live.reduce((a: number, r: any) => a + r.completed_count + r.blocked_count, 0);
  const drafts = routes.filter((r: any) => r.status === 'draft').length;

  return (
    <>
      <PageHeader
        title={`📮 Canada Post · ${day(routes[0].service_date)}`}
        sub={<><Link href="/admin/routes" className="text-sky-700">← Routes</Link> · {live.length} drivers, split by area {routes.some((r: any) => r.matrix_simulated) && <Tag tone="warning">Simulated travel times</Tag>}</>}
        actions={drafts > 0 ? (
          <form action={publishGroupAction}>
            <input type="hidden" name="groupId" value={id} />
            <button className={btn()}>Publish {drafts === 1 ? 'draft' : `all ${drafts} drafts`} to drivers</button>
          </form>
        ) : undefined}
      />
      {sp.msg && <div className="mb-4"><Notice tone="success">{sp.msg}</Notice></div>}
      {sp.error && <div className="mb-4"><Notice tone="danger">{sp.error}</Notice></div>}

      <Card className="mb-4">
        <div className="mb-2 text-sm font-medium text-slate-800">{done} of {total} mailboxes done</div>
        <Progress done={done} total={total} />
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {routes.map((r: any) => (
          <Card key={r.id} title={<Link href={`/admin/routes/${r.id}`} className="hover:underline">{r.name || 'Mailbox route'}</Link>} actions={<Status status={r.status} />}>
            <div className="mb-3 text-sm text-slate-700">
              <div><strong>{r.driver_name}</strong> · {r.stop_count} mailboxes</div>
              <div className="text-slate-600">Planned start {t(r.planned_start)} · about {hours(r.planned_minutes)} · est. finish {t(r.est_finish)}</div>
            </div>
            <Progress done={r.completed_count + r.blocked_count} total={r.stop_count} />
            {r.blocked_count > 0 && <div className="mt-2"><Tag tone="warning">{r.blocked_count} blocked</Tag></div>}
            <Link href={`/admin/routes/${r.id}`} className={`${btn('secondary', 'sm')} mt-3`}>Open route · move stops</Link>
          </Card>
        ))}
      </div>
      <p className="mt-4 text-sm text-slate-600">To even out the work, open a route, tick the mailboxes that have not started, and move them to another driver. You can do this before or during the shift.</p>
    </>
  );
}
