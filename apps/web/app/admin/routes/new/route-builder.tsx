'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { btn, Card, Field, input, Notice, Tag } from '@/components/ui';
import { createRouteAction } from '../../actions';
import { createMailboxRoutesAction } from '../../mailboxes/actions';

type Stop = { id: string; label: string; sub: string; minutes: number; optedOut: boolean };
type RouteType = 'homes' | 'mailboxes';

interface Props {
  initialType: RouteType;
  drivers: { id: string; full_name: string }[];
  homes: Stop[];
  mailboxes: Stop[];
  defaults: { date: string; time: string; start: { address: string; lat: number; lng: number } };
  simulatedRouting: boolean;
}

export function RouteBuilder({ initialType, drivers, homes, mailboxes, defaults, simulatedRouting }: Props) {
  const router = useRouter();
  const [type, setType] = useState<RouteType>(initialType);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [driverId, setDriverId] = useState(drivers[0]?.id ?? '');
  const [crew, setCrew] = useState<string[]>(drivers[0] ? [drivers[0].id] : []);
  const [start, setStart] = useState(defaults.start);
  // Mailbox routes start with every box picked: the usual job is "all of them".
  const [selected, setSelected] = useState<Set<string>>(new Set(initialType === 'mailboxes' ? mailboxes.map((m) => m.id) : []));
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const items = type === 'homes' ? homes : mailboxes;
  const shown = useMemo(() => items.filter((p) => `${p.label} ${p.sub}`.toLowerCase().includes(q.toLowerCase())), [items, q]);
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleCrew = (id: string) => setCrew((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const switchType = (t: RouteType) => {
    if (t === type) return;
    setType(t);
    setQ('');
    setError('');
    setSelected(new Set(t === 'mailboxes' ? mailboxes.map((m) => m.id) : []));
  };
  const minutes = items.filter((p) => selected.has(p.id)).reduce((a, p) => a + p.minutes, 0);
  const base = { serviceDate: date, plannedStartTime: time, startAddress: start.address, startLat: start.lat, startLng: start.lng, propertyIds: [...selected] };

  const submit = () => {
    setError('');
    startTransition(async () => {
      if (type === 'homes') {
        const r = await createRouteAction({ ...base, driverId });
        if (r.ok) router.push(`/admin/routes/${r.id}?msg=${encodeURIComponent('Draft created with a suggested order. Review it, then publish.')}`);
        else setError(r.error);
        return;
      }
      const r = await createMailboxRoutesAction({ ...base, driverIds: crew });
      if (!r.ok) return setError(r.error);
      if (r.groupId) router.push(`/admin/routes/group/${r.groupId}?msg=${encodeURIComponent(`${r.routeIds.length} draft routes created, split by area. Check them, then publish.`)}`);
      else router.push(`/admin/routes/${r.routeIds[0]}?msg=${encodeURIComponent('Draft created with a suggested order. Review it, then publish.')}`);
    });
  };

  const canSubmit = selected.size > 0 && (type === 'homes' ? !!driverId : crew.length > 0 && crew.length <= selected.size);
  const label = type === 'homes' ? 'Create draft with suggested order' : crew.length > 1 ? `Split by area into ${crew.length} draft routes` : 'Create draft with suggested order';

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Route type" className="inline-flex rounded-lg bg-slate-100 p-1">
        {([['homes', '🏠 Homes', homes.length], ['mailboxes', '📮 Mailboxes', mailboxes.length]] as const).map(([v, l, n]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={type === v}
            onClick={() => switchType(v)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium ${type === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {l} <span className="text-slate-400">({n})</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={type === 'homes' ? 'Day, driver and start' : 'Day, drivers and start'}>
          <div className="space-y-3">
            <Field label="Service date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} /></Field>
            <Field label="Planned start time" hint="Local time (America/Moncton)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={input} /></Field>
            {type === 'homes' ? (
              <Field label="Driver">
                <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={input}>
                  {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              </Field>
            ) : (
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-slate-700">Drivers</legend>
                <div className="space-y-1 rounded-lg border border-slate-200 p-2">
                  {drivers.map((d) => (
                    <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-slate-50">
                      <input type="checkbox" className="h-4 w-4" checked={crew.includes(d.id)} onChange={() => toggleCrew(d.id)} />
                      {d.full_name}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {crew.length > 1
                    ? `The mailboxes are split by area into ${crew.length} routes that do not overlap, balanced by time. Each driver sees only their own.`
                    : 'Pick two or more drivers to split the mailboxes between them by area.'}
                </p>
              </fieldset>
            )}
            <Field label="Start location"><input value={start.address} onChange={(e) => setStart({ ...start, address: e.target.value })} className={input} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Start latitude" value={start.lat} onChange={(e) => setStart({ ...start, lat: Number(e.target.value) })} className={input} />
              <input aria-label="Start longitude" value={start.lng} onChange={(e) => setStart({ ...start, lng: Number(e.target.value) })} className={input} />
            </div>
            {simulatedRouting && <Notice tone="warning">Travel times are simulated in development (not real road times).</Notice>}
          </div>
        </Card>

        <Card
          title={`${type === 'homes' ? 'Properties' : 'Mailboxes'} (${selected.size} selected${selected.size ? ` · ${Math.round(minutes / 6) / 10} h at stops` : ''})`}
          className="lg:col-span-2"
          actions={<div className="flex gap-2 text-sm"><button type="button" className="text-sky-700" onClick={() => setSelected(new Set([...selected, ...shown.map((p) => p.id)]))}>{q ? 'Select all shown' : 'Select all'}</button><button type="button" className="text-slate-600" onClick={() => setSelected(new Set())}>Clear</button></div>}
        >
          {items.length === 0 ? (
            <p className="text-sm text-slate-600">
              {type === 'homes' ? 'No active properties yet.' : <>No active mailboxes yet. <Link href="/admin/mailboxes/import" className="text-sky-700 underline">Import the Canada Post sheet</Link> first.</>}
            </p>
          ) : (
            <>
              <input placeholder={type === 'homes' ? 'Filter by address or client' : 'Filter by site ID or street'} value={q} onChange={(e) => setQ(e.target.value)} className={`${input} mb-3`} />
              <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-auto">
                {shown.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-3 py-2 text-sm hover:bg-slate-50">
                      <input type="checkbox" className="h-4 w-4" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                      <span className="flex-1"><span className="font-medium">{p.label}</span> <span className="text-slate-500">· {p.sub}</span></span>
                      {p.optedOut && <Tag tone="danger">Opted out</Tag>}
                      <span className="text-xs text-slate-500">{p.minutes} min</span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && <div className="mt-3"><Notice tone="danger">{error}</Notice></div>}
          <button type="button" disabled={pending || !canSubmit} onClick={submit} className={`${btn()} mt-4`}>
            {pending ? 'Working out the best order…' : label}
          </button>
        </Card>
      </div>
    </div>
  );
}
