import Link from 'next/link';
import { listMailboxes, mailboxCounts } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { Card, Empty, input, inputInline, LinkButton, Notice, PageHeader, Tag } from '@/components/ui';
import { day } from '@/lib/format';

const SHOW = [['active', 'Active'], ['inactive', 'Inactive'], ['all', 'All']] as const;

export default async function MailboxesPage({ searchParams }: { searchParams: Promise<{ q?: string; show?: string; msg?: string }> }) {
  const user = await requirePageRole('admin');
  const sp = await searchParams;
  const q = sp.q ?? '';
  const show = (SHOW.find(([v]) => v === sp.show)?.[0] ?? 'active') as 'active' | 'inactive' | 'all';
  const [boxes, counts] = await Promise.all([listMailboxes(user, { q, show }), mailboxCounts(user)]);
  return (
    <>
      <PageHeader
        title="📮 Mailboxes"
        sub={`Canada Post · ${counts.active} active${counts.inactive ? ` · ${counts.inactive} inactive` : ''} · No messages are ever sent for mailboxes`}
        actions={
          <>
            <LinkButton href="/admin/mailboxes/import" variant="secondary">Import Excel</LinkButton>
            <LinkButton href="/admin/routes/new?type=mailboxes" variant="secondary">New mailbox route</LinkButton>
            <LinkButton href="/admin/mailboxes/new">Add mailbox</LinkButton>
          </>
        }
      />
      {sp.msg && <div className="mb-4"><Notice tone="success">{sp.msg}</Notice></div>}
      <form className="mb-4 flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={q} placeholder="Search site ID or street" className={input.replace('w-full', 'w-full sm:w-80')} />
        <select name="show" defaultValue={show} className={inputInline} aria-label="Show">
          {SHOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className="rounded-lg px-3 py-2 text-sm font-medium text-sky-700 hover:bg-sky-50">Search</button>
      </form>
      <Card>
        {boxes.length === 0 ? (
          <Empty>
            {q || show !== 'active' ? 'No mailboxes match.' : <>No mailboxes yet. <Link href="/admin/mailboxes/import" className="text-sky-700 underline">Import the Canada Post sheet</Link> or add one by hand.</>}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Site ID</th>
                  <th className="py-2 pr-4">Where</th>
                  <th className="py-2 pr-4 text-right">Minutes</th>
                  <th className="py-2 pr-4">Last cleared</th>
                  <th className="py-2">Driver notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {boxes.map((b: any) => (
                  <tr key={b.id} className={`align-top hover:bg-slate-50 ${b.active ? '' : 'text-slate-400'}`}>
                    <td className="whitespace-nowrap py-2 pr-4">
                      <Link href={`/admin/mailboxes/${b.id}`} className={`font-medium tabular-nums hover:underline ${b.active ? 'text-sky-800' : 'text-slate-500'}`}>📮 {b.site_id}</Link>
                      {!b.active && <> <Tag>Inactive</Tag></>}
                    </td>
                    <td className="py-2 pr-4">{b.address}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{b.service_minutes}</td>
                    <td className="whitespace-nowrap py-2 pr-4">{b.last_done ? day(b.last_done) : <span className="text-slate-400">Never</span>}</td>
                    <td className="max-w-xs truncate py-2 text-slate-600" title={b.instructions}>{b.instructions || '—'}</td>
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
