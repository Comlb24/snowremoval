import Link from 'next/link';
import { requirePageRole } from '@/lib/session';
import { PageHeader } from '@/components/ui';
import { MailboxImportForm } from './import-form';

export default async function ImportMailboxesPage() {
  await requirePageRole('admin');
  return (
    <>
      <PageHeader
        title="Import mailboxes"
        sub={<><Link href="/admin/mailboxes" className="text-sky-700">← Mailboxes</Link> · Upload the Canada Post sheet, check the preview, then save. Boxes are matched by site ID, so uploading the sheet again updates boxes and never makes duplicates.</>}
      />
      <MailboxImportForm />
    </>
  );
}
