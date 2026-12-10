'use client';
import { useRef, useState } from 'react';
import { MAX_RESIDENTS } from '@snow/core';
import { btn, Field, input } from '@/components/ui';
import { COMING_SOON } from '@/lib/features';

export interface ResidentValue {
  name: string;
  email: string;
  phone: string;
  channel: string;
}

/** The resident blocks of the property form. Each block has its own contact details and send method. Up to 10. */
export function ResidentFields({ initial }: { initial: ResidentValue[] }) {
  // Each block keeps a stable key, so removing one never changes what is typed in the others.
  const next = useRef(initial.length);
  const [rows, setRows] = useState(() => initial.map((r, i) => ({ key: i, ...r })));
  const full = rows.length >= MAX_RESIDENTS;

  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={r.key} className="rounded-lg border border-slate-200 bg-white p-3">
          <input type="hidden" name="residentKey" value={r.key} />
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">Resident {i + 1}</span>
            <button type="button" className={btn('secondary', 'sm')} onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))}>Remove</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Resident name"><input name={`residentName-${r.key}`} autoComplete="off" defaultValue={r.name} placeholder="e.g. Alex Martin" className={input} /></Field>
            <Field label="Resident email"><input name={`residentEmail-${r.key}`} type="email" autoComplete="off" defaultValue={r.email} placeholder="alex@example.com" className={input} /></Field>
            <Field label="Resident phone"><input name={`residentPhone-${r.key}`} type="tel" autoComplete="off" defaultValue={r.phone} placeholder="506-555-0123" className={input} /></Field>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-1 text-sm font-medium text-slate-700">Send this resident’s updates by</legend>
            <div className="flex flex-wrap gap-4">
              {[['sms', 'SMS'], ['email', 'Email'], ['voice', 'Phone call']].map(([v, l]) => {
                // Phone calls are not live yet. A resident already set to calls keeps the choice, so saving never drops it.
                const off = v === 'voice' && COMING_SOON.voiceCalls && r.channel !== 'voice';
                return (
                  <label key={v} className={`inline-flex items-center gap-2 text-sm ${off ? 'text-slate-400' : ''}`}>
                    <input type="radio" name={`residentChannel-${r.key}`} value={v} defaultChecked={v === r.channel} disabled={off} /> {l}
                    {v === 'voice' && COMING_SOON.voiceCalls && ' (coming soon)'}
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={btn('secondary', 'sm')}
          disabled={full}
          onClick={() => {
            const key = next.current++;
            setRows((cur) => (cur.length >= MAX_RESIDENTS ? cur : [...cur, { key, name: '', email: '', phone: '', channel: 'sms' }]));
          }}
        >
          + Add resident
        </button>
        <span className="text-xs text-slate-500">{rows.length} of {MAX_RESIDENTS}{full && ' · the most a property can have'}</span>
      </div>
    </div>
  );
}
