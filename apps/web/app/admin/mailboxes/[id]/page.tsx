import Link from 'next/link';
import { notFound } from 'next/navigation';
import { config, getMailbox } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { btn, Card, Notice, PageHeader, Status, Tag } from '@/components/ui';
import { day, t } from '@/lib/format';
import { setMailboxActiveAction } from '../actions';
import { MailboxForm } from '../mailbox-form';

export default async function MailboxPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; error?: string }> }) {
  const user = await requirePageRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const data = await getMailbox(user, id);
  if (!data) notFound();
  const { box, history } = data;
  const c = config();
  const office = Object.entries((box.extra ?? {}) as Record<string, string>);

  return (
    <>
      <PageHeader
        title={`📮 ${box.site_id}`}
        sub={<><Link href="/admin/mailboxes" className="text-sky-700">← Mailboxes</Link> · {box.address}</>}
        actions={box.active ? <Tag tone="success">Active</Tag> : <Tag>Inactive</Tag>}
      />
      {sp.msg && <div className="mb-4"><Notice tone="success">{sp.msg}</Notice></div>}
      {sp.error && <div className="mb-4"><Notice tone="danger">{sp.error}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Mailbox details" className="lg:col-span-2">
          <MailboxForm box={box} mapKey={c.googleMapsBrowserKey} defaultCenter={c.defaultStart} />
        </Card>

        <div className="space-y-4">
          <Card title="Service">
            <p className="mb-3 text-sm text-slate-700">
              {box.active ? 'Active mailboxes can be added to mailbox routes.' : 'Inactive mailboxes are left off new routes. Their history is kept.'}
            </p>
            <form action={setMailboxActiveAction}>
              <input type="hidden" name="id" value={box.id} />
              <input type="hidden" name="active" value={box.active ? 'false' : 'true'} />
              <button className={btn(box.active ? 'danger' : 'secondary', 'sm')}>{box.active ? 'Mark inactive' : 'Mark active'}</button>
            </form>
          </Card>
          {office.length > 0 && (
            <Card title="From the Canada Post sheet">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                {office.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="text-slate-900">{v}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
        </div>
      </div>

      <Card title={`History (${history.length})`} className="mt-4">
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">This mailbox has not been on a route yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="py-2 pr-4">Date</th><th className="py-2 pr-4">Driver</th><th className="py-2 pr-4">Result</th><th className="py-2 pr-4">Photos</th><th className="py-2">Note</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h: any) => (
                  <tr key={h.stop_id} className="align-top">
                    <td className="whitespace-nowrap py-2 pr-4"><Link href={`/admin/routes/${h.route_id}`} className="text-sky-800 hover:underline">{day(h.service_date)}</Link></td>
                    <td className="py-2 pr-4">{h.driver_name}</td>
                    <td className="py-2 pr-4">
                      <Status status={h.status} /> {h.finished_at && <span className="text-xs text-slate-500">{t(h.finished_at)}</span>}
                      {h.status === 'blocked' && <div className="text-xs text-amber-800">{h.block_reason ?? 'Blocked'}</div>}
                    </td>
                    <td className="py-2 pr-4">
                      {(h.photo_ids ?? []).length ? (
                        <span className="flex flex-wrap gap-1">
                          {(h.photo_ids as string[]).map((pid, i) => (
                            <a key={pid} href={`/api/photos/${pid}`} target="_blank" rel="noreferrer" className="text-sky-700 underline">📷 {i + 1}</a>
                          ))}
                        </span>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-2 text-slate-600">{h.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
