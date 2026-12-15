'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { BLOCK_REASONS, formatPhone } from '@snow/core';
import { driverPost, shrinkPhoto } from '../../../../client-api';
import { BigSub, Panel, bigBtn } from '../../../../shared';

/** Mailboxes have no driveway: same reasons, worded for a box on the street. */
const MAILBOX_REASON_LABELS: Partial<Record<(typeof BLOCK_REASONS)[number], string>> = { 'Vehicle in driveway': 'Vehicle in the way' };

function Alert({ tone, children }: { tone: 'success' | 'warning' | 'danger'; children: React.ReactNode }) {
  const c = { success: 'bg-emerald-50 text-emerald-800 ring-emerald-300', warning: 'bg-amber-50 text-amber-900 ring-amber-300', danger: 'bg-rose-50 text-rose-800 ring-rose-300' }[tone];
  return <p role={tone === 'success' ? 'status' : 'alert'} className={`rounded-lg px-3 py-2 text-base ring-1 ring-inset ${c}`}>{children}</p>;
}

export function Navigate({ dest, mail }: { dest: string; mail: boolean }) {
  return (
    <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`} target="_blank" rel="noopener noreferrer" className={bigBtn('primary')}>
      Navigate
      <BigSub>{mail ? 'Opens Google Maps at the GPS pin' : 'Opens Google Maps'}</BigSub>
    </a>
  );
}

export function OnMyWay({ stopId, clientName, address, sentAt }: { stopId: string; clientName: string; address: string; sentAt: string | null }) {
  const [at, setAt] = useState<string | null>(sentAt);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'warning' | 'danger'; text: string } | null>(null);
  const send = async () => {
    if (!window.confirm(`Send "On my way"?\n\n${clientName} gets a message that you are coming to ${address}.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await driverPost<{ result: string; at?: string; error?: string }>(`/api/driver/stops/${stopId}/on-my-way`);
      if ((r.result === 'sent' || r.result === 'already_sent') && r.at) setAt(new Date(r.at).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }));
      else if (r.result === 'opted_out') setMsg({ tone: 'warning', text: 'Not sent: this client asked not to get messages.' });
      else if (r.result === 'no_contact') setMsg({ tone: 'warning', text: 'Not sent: no phone number or email on file.' });
      else setMsg({ tone: 'danger', text: `Not sent: ${r.error ?? 'please try again.'}` });
    } catch (e) {
      setMsg({ tone: 'warning', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {at ? (
        <Alert tone="success">✓ Client told you are on the way · {at}</Alert>
      ) : (
        <button type="button" onClick={send} disabled={busy} className={bigBtn('secondary')}>
          {busy ? 'Sending…' : 'On my way'}
          <BigSub>Texts the client that you are coming</BigSub>
        </button>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}

export function StopActions({ routeId, stopId, status, mail, photoCount, savedNote }: { routeId: string; stopId: string; status: string; mail: boolean; photoCount: number; savedNote: string | null }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [blocking, setBlocking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [photos, setPhotos] = useState(photoCount);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const closed = status === 'completed' || status === 'blocked';

  const setStatus = async (next: 'in_progress' | 'completed' | 'blocked', blockReason?: string) => {
    setBusy(next);
    setMsg(null);
    try {
      await driverPost('/api/driver/stop-updates', {
        clientUuid: crypto.randomUUID(),
        stopId,
        status: next,
        note: note.trim() || undefined,
        blockReason,
        occurredAt: new Date().toISOString(),
      });
      setBlocking(false);
      if (next === 'in_progress') router.refresh();
      else router.push(`/driver/route/${routeId}`);
    } catch (e) {
      setMsg({ tone: 'danger', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy('photo');
    setMsg(null);
    try {
      const blob = await shrinkPhoto(file);
      const form = new FormData();
      form.set('clientUuid', crypto.randomUUID());
      form.set('stopId', stopId);
      form.set('photo', blob, 'photo.jpg');
      await driverPost('/api/driver/photos', form);
      setPhotos((n) => n + 1);
      setMsg({ tone: 'success', text: '✓ Photo saved.' });
    } catch (e) {
      setMsg({ tone: 'danger', text: `Photo not saved: ${(e as Error).message}` });
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <>
      {msg && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {!closed && (
        <Panel className="space-y-2.5">
          {status === 'pending' && (
            <button type="button" onClick={() => setStatus('in_progress')} disabled={!!busy} className={bigBtn('primary')}>
              {busy === 'in_progress' ? 'Saving…' : 'Start this stop'}
            </button>
          )}
          <button type="button" onClick={() => setStatus('completed')} disabled={!!busy} className={bigBtn('success')}>
            {busy === 'completed' ? 'Saving…' : 'Mark completed'}
            <BigSub>{photos > 0 ? 'Photo attached' : 'Photo is optional'}</BigSub>
          </button>
          {!blocking ? (
            <button type="button" onClick={() => setBlocking(true)} disabled={!!busy} className={bigBtn('warning')}>
              {mail ? 'Cannot clear this box' : 'Blocked — cannot clear'}
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-base font-bold">{mail ? 'What is stopping you?' : 'What is blocking the driveway?'}</p>
              {BLOCK_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setStatus('blocked', r)} disabled={!!busy} className={bigBtn('warning')}>
                  {(mail && MAILBOX_REASON_LABELS[r]) || r}
                </button>
              ))}
              <button type="button" onClick={() => setBlocking(false)} className="w-full p-3 text-base text-slate-600">Cancel</button>
            </div>
          )}
        </Panel>
      )}
      <Panel>
        <p className="mb-1.5 text-sm font-bold text-slate-600">{closed ? 'PHOTOS' : 'OPTIONAL'}</p>
        {!closed && <input
          aria-label="Short note"
          placeholder="Short note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          className="mb-2.5 block w-full rounded-xl border border-slate-300 px-3.5 py-3 text-lg focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
        />}
        {!closed && <p className="mb-2.5 text-sm text-slate-500">The note is saved when you tap Start, Completed or Blocked.</p>}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy} className={bigBtn('secondary')}>
          {busy === 'photo' ? 'Uploading…' : mail ? 'Add photo' : 'Add driveway photo'}
          <BigSub>{photos} saved</BigSub>
        </button>
        {savedNote ? <p className="mt-2.5 text-base text-slate-600">Saved note: {savedNote}</p> : null}
      </Panel>
    </>
  );
}

export function CallClient({ stopId }: { stopId: string }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const reveal = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await driverPost<{ phone: string | null }>(`/api/driver/stops/${stopId}/phone`);
      if (r.phone) setPhone(r.phone);
      else setMsg('No phone number on file.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel>
      <p className="mb-1.5 text-sm font-bold text-slate-600">CLIENT PHONE</p>
      <p className="mb-2.5 text-base text-slate-600">Only for problems on site, such as a vehicle blocking the driveway.</p>
      {phone ? (
        <a href={`tel:${phone}`} className={bigBtn('secondary')}>Call {formatPhone(phone)}</a>
      ) : (
        <button type="button" onClick={reveal} disabled={busy} className={bigBtn('secondary')}>{busy ? 'Loading…' : 'Show phone number'}</button>
      )}
      {msg && <div className="mt-2"><Alert tone="warning">{msg}</Alert></div>}
    </Panel>
  );
}
