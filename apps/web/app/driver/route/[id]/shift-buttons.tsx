'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { driverPost } from '../../client-api';
import { BigSub, bigBtn } from '../../shared';

export function ShiftButton({ routeId, action, plannedStart }: { routeId: string; action: 'start' | 'end'; plannedStart?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const go = async () => {
    setBusy(true);
    setMsg('');
    try {
      await driverPost(`/api/driver/routes/${routeId}/shift`, { action });
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-2">
      <button type="button" onClick={go} disabled={busy} className={bigBtn(action === 'start' ? 'primary' : 'success')}>
        {busy ? 'Saving…' : action === 'start' ? 'Start shift' : 'Finish shift'}
        {action === 'start' && plannedStart ? <BigSub>Planned start {plannedStart}</BigSub> : null}
      </button>
      {msg && <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-base text-rose-800 ring-1 ring-rose-300">{msg}</p>}
    </div>
  );
}
