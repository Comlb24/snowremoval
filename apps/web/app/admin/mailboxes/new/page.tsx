import Link from 'next/link';
import { config } from '@snow/server';
import { requirePageRole } from '@/lib/session';
import { Card, Notice, PageHeader } from '@/components/ui';
import { MailboxForm } from '../mailbox-form';

export default async function NewMailboxPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requirePageRole('admin');
  const { error } = await searchParams;
  const c = config();
  return (
    <>
      <PageHeader title="Add mailbox" sub={<Link href="/admin/mailboxes" className="text-sky-700">← Mailboxes</Link>} />
      {error && <div className="mb-4"><Notice tone="danger">{error}</Notice></div>}
      <Card>
        <MailboxForm mapKey={c.googleMapsBrowserKey} defaultCenter={c.defaultStart} />
      </Card>
    </>
  );
}
