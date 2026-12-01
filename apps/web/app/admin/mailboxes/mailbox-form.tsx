'use client';
import { useEffect, useRef, useState } from 'react';
import { MAILBOX_DEFAULT_MINUTES } from '@snow/core';
import { btn, Field, input } from '@/components/ui';
import { googleLibrary } from '@/components/google-maps';
import { saveMailboxAction } from './actions';

const fmt = (n: number) => String(Math.round(n * 1e7) / 1e7);

/**
 * Map with a pin the admin can drag (or click to move). Without a Google key, or if the map
 * cannot load, the latitude and longitude boxes still work on their own.
 */
function PinMap({ apiKey, lat, lng, onMove }: { apiKey: string; lat: number; lng: number; onMove: (lat: number, lng: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const marker = useRef<any>(null);
  const map = useRef<any>(null);
  const [failed, setFailed] = useState(false);
  const move = useRef(onMove);
  move.current = onMove;

  useEffect(() => {
    let alive = true;
    // Google calls this when the key is refused (for example, this web address is not allowed for the key).
    (window as any).gm_authFailure = () => { if (alive) setFailed(true); };
    (async () => {
      try {
        const [{ Map }, { Marker }] = await Promise.all([googleLibrary(apiKey, 'maps'), googleLibrary(apiKey, 'marker')]);
        if (!alive || !el.current) return;
        map.current = new Map(el.current, { center: { lat, lng }, zoom: 18, mapTypeId: 'hybrid', streetViewControl: false, fullscreenControl: true, tilt: 0 });
        marker.current = new Marker({ map: map.current, position: { lat, lng }, draggable: true, title: 'Drag to the mailbox' });
        marker.current.addListener('dragend', (e: any) => move.current(e.latLng.lat(), e.latLng.lng()));
        map.current.addListener('click', (e: any) => {
          marker.current.setPosition(e.latLng);
          move.current(e.latLng.lat(), e.latLng.lng());
        });
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
    // The map is created once; later position changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  useEffect(() => {
    if (!marker.current || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const cur = marker.current.getPosition();
    if (cur && Math.abs(cur.lat() - lat) < 1e-8 && Math.abs(cur.lng() - lng) < 1e-8) return;
    marker.current.setPosition({ lat, lng });
    map.current?.panTo({ lat, lng });
  }, [lat, lng]);

  if (failed) return <p className="rounded-lg bg-white px-3 py-2 text-sm text-slate-600 ring-1 ring-slate-200">The map could not load here. Type the latitude and longitude, or use “Check this point in Google Maps”.</p>;
  return <div ref={el} className="h-72 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" aria-label="Map: drag the pin to the mailbox" />;
}

export function MailboxForm({ box, mapKey, defaultCenter }: { box?: any; mapKey: string | null; defaultCenter: { lat: number; lng: number } }) {
  const [lat, setLat] = useState(box ? fmt(box.lat) : '');
  const [lng, setLng] = useState(box ? fmt(box.lng) : '');
  const nLat = Number(lat);
  const nLng = Number(lng);
  const valid = lat !== '' && lng !== '' && Number.isFinite(nLat) && Number.isFinite(nLng) && Math.abs(nLat) <= 90 && Math.abs(nLng) <= 180;
  const pin = valid ? { lat: nLat, lng: nLng } : defaultCenter;

  return (
    <form action={saveMailboxAction} className="space-y-4">
      {box && <input type="hidden" name="id" value={box.id} />}
      {box && <input type="hidden" name="active" value={box.active ? 'true' : 'false'} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Site ID" hint="Canada Post box number, e.g. E1C3108">
          <input name="siteId" required defaultValue={box?.site_id ?? ''} placeholder="E1C3108" className={`${input} uppercase`} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Where the box is" hint="Shown to the driver, e.g. ACROSS 101 GROSS AVE">
            <input name="address" required defaultValue={box?.address ?? ''} placeholder="ACROSS 101 GROSS AVE" className={input} />
          </Field>
        </div>
      </div>

      <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-900">GPS location</legend>
        <p className="text-sm text-slate-600">“Navigate” in the driver app goes to this exact point.{mapKey ? ' Drag the pin, or click the map to move it.' : ''}</p>
        {mapKey && <PinMap apiKey={mapKey} lat={pin.lat} lng={pin.lng} onMove={(a, b) => { setLat(fmt(a)); setLng(fmt(b)); }} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Latitude"><input name="lat" required inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="46.1098184" className={input} /></Field>
          <Field label="Longitude"><input name="lng" required inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-64.8188909" className={input} /></Field>
        </div>
        {valid && (
          <a href={`https://www.google.com/maps/search/?api=1&query=${nLat},${nLng}`} target="_blank" rel="noreferrer" className="text-sm text-sky-700 underline">
            Check this point in Google Maps ↗
          </a>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Minutes per visit" hint="Used for time estimates">
          <input name="serviceMinutes" type="number" min={1} max={480} defaultValue={box?.service_minutes ?? MAILBOX_DEFAULT_MINUTES} className={input} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Driver notes" hint="Optional, e.g. snowbank side, 2 boxes, use shovel">
            <textarea name="instructions" rows={2} maxLength={1000} defaultValue={box?.instructions ?? ''} className={input} />
          </Field>
        </div>
      </div>
      <button className={btn()}>{box ? 'Save changes' : 'Add mailbox'}</button>
    </form>
  );
}
