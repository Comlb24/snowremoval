import { config, driverOptions, listActiveProperties } from '@snow/server';
import { localDate, addMinutes, mailboxPlace } from '@snow/core';
import { requirePageRole } from '@/lib/session';
import { PageHeader } from '@/components/ui';
import { RouteBuilder } from './route-builder';

export default async function NewRoutePage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const user = await requirePageRole('admin');
  const { type } = await searchParams;
  const c = config();
  const [drivers, properties] = await Promise.all([driverOptions(user), listActiveProperties(user)]);
  return (
    <>
      <PageHeader title="New route" sub="Pick the type, day, driver and stops. We suggest an efficient order; you can change it on the next screen before publishing." />
      <RouteBuilder
        initialType={type === 'mailboxes' ? 'mailboxes' : 'homes'}
        drivers={drivers}
        homes={properties.filter((p: any) => p.kind === 'home').map((p: any) => ({ id: p.id, label: p.address, sub: p.client_name, minutes: p.service_minutes, optedOut: p.opted_out }))}
        mailboxes={properties.filter((p: any) => p.kind === 'mailbox').map((p: any) => ({ id: p.id, label: `📮 ${p.site_id}`, sub: mailboxPlace(p.address, p.extra), minutes: p.service_minutes, optedOut: false }))}
        defaults={{ date: localDate(addMinutes(new Date(), 12 * 60), c.timeZone), time: '07:00', start: c.defaultStart }}
        simulatedRouting={c.routingMode === 'mock'}
      />
    </>
  );
}
