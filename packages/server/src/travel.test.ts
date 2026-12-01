import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMinutes, localDate } from '@snow/core';
import {
  setConfig, loadConfig, useMemoryDb, asSystem, seedDemoData, DEMO, setRoutingProvider, estimateMinutes, mockRouting,
  createMailbox, updateMailbox, getMailbox, createMailboxRoutes, getRouteDetail, moveStopsToRoute, purgeOldTravelTimes, NEAREST_STOPS,
  type LatLng, type RoutingProvider, type SessionUser,
} from './index';

const admin: SessionUser = { id: DEMO.admin, role: 'admin' };
const count = async (sql: string, p: unknown[] = []) => (await asSystem((tx) => tx.query<{ n: number }>(sql, p)))[0].n;

/** Pretend Google: real time = 1.3 × the distance estimate. Counts every pair it is asked for. */
let asked = 0;
const realMinutes = (a: LatLng, b: LatLng) => Math.round(estimateMinutes(a, b) * 1.3 * 10) / 10;
const fakeGoogle: RoutingProvider = {
  name: 'google',
  simulated: false,
  geocode: mockRouting.geocode,
  matrix: () => { throw new Error('the full matrix must not be used'); },
  async pairs(origin, dests) {
    asked += dests.length;
    return dests.map((d) => realMinutes(origin, d));
  },
};

const N = 30;
let boxIds: string[] = [];
let tomorrow = '';
const START = { lat: 46.1, lng: -64.8 };
const build = (driverIds: string[]) =>
  createMailboxRoutes(admin, { serviceDate: tomorrow, plannedStartTime: '08:00', startAddress: 'Yard', startLat: START.lat, startLng: START.lng, driverIds, propertyIds: boxIds });

beforeAll(async () => {
  setConfig(loadConfig({ APP_ENV: 'test', LOCAL_STORAGE_DIR: `/tmp/snow-test-travel-${process.pid}` } as any));
  await useMemoryDb();
  await seedDemoData(); // with simulated routing
  tomorrow = localDate(addMinutes(new Date(), 24 * 60), 'America/Moncton');
  // A 6 × 5 grid of boxes, about 300 m apart.
  for (let i = 0; i < N; i++) {
    boxIds.push(await createMailbox(admin, { siteId: `E1C${9000 + i}`, address: `BOX ${i}`, lat: 46.09 + Math.floor(i / 6) * 0.003, lng: -64.82 + (i % 6) * 0.004 }));
  }
  setRoutingProvider(fakeGoogle);
}, 60_000);

afterAll(() => setRoutingProvider(null));

describe('road times: 5 closest, saved for 30 days', () => {
  it('the first build looks up only nearby pairs (not every pair) and saves them', async () => {
    asked = 0;
    await build([DEMO.driver1]);
    const points = N + 1; // boxes + start
    expect(asked).toBeGreaterThan(0);
    // 5 closest per point, plus at most a few legs of the chosen order: far less than every pair.
    expect(asked).toBeLessThanOrEqual(points * NEAREST_STOPS + points);
    expect(asked).toBeLessThan(points * (points - 1) / 4);
    expect(await count('select count(*)::int as n from travel_times')).toBe(asked);
  });

  it('every leg the driver drives uses the real road time', async () => {
    const r = await build([DEMO.driver1]);
    const { stops, route } = (await getRouteDetail(admin, r.routeIds[0]))!;
    const at = new Map((await asSystem((tx) => tx.query<any>('select id, lat, lng from properties where kind = $1', ['mailbox']))).map((p) => [p.id, { lat: p.lat, lng: p.lng }]));
    let prev: LatLng = { lat: route.start_lat, lng: route.start_lng };
    for (const s of stops) {
      const here = at.get(s.property_id)!;
      expect(Number(s.drive_minutes)).toBeCloseTo(realMinutes(prev, here), 1);
      prev = here;
    }
  });

  it('building again, splitting and moving boxes reuse saved times: no new lookups', async () => {
    asked = 0;
    const r = await build([DEMO.driver1, DEMO.driver2]);
    const { stops } = (await getRouteDetail(admin, r.routeIds[0]))!;
    const pending = stops.filter((s: any) => s.status === 'pending').slice(0, 2).map((s: any) => s.id);
    await moveStopsToRoute(admin, r.routeIds[0], pending, r.routeIds[1]);
    // Splitting and moving create a few new legs actually driven (e.g. start → first box of each part,
    // or between boxes that were never close neighbours). Far fewer than a full lookup.
    expect(asked).toBeLessThanOrEqual(30);
    asked = 0;
    await build([DEMO.driver1]);
    expect(asked).toBe(0);
  });

  it('fixing one box’s GPS looks up only that box again', async () => {
    const { box } = (await getMailbox(admin, boxIds[0]))!;
    await updateMailbox(admin, boxIds[0], { siteId: box.site_id, address: box.address, lat: box.lat + 0.0005, lng: box.lng, active: true });
    asked = 0;
    await build([DEMO.driver1]);
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThanOrEqual(NEAREST_STOPS * 2 + 4);
  });

  it('times older than 30 days are looked up again, and deleted by the clean-up', async () => {
    await asSystem((tx) => tx.query(`update travel_times set fetched_at = now() - interval '31 days'`));
    asked = 0;
    await build([DEMO.driver1]);
    expect(asked).toBeGreaterThan(N);
    await asSystem((tx) => tx.query(`insert into travel_times (from_key, to_key, minutes, provider, fetched_at) values ('old', 'old2', 1, 'google', now() - interval '40 days')`));
    await purgeOldTravelTimes();
    expect(await count(`select count(*)::int as n from travel_times where fetched_at < now() - interval '30 days'`)).toBe(0);
    expect(await count('select count(*)::int as n from travel_times')).toBeGreaterThan(0);
  });

  it('no signed-in user can read saved road times', async () => {
    const { asUser } = await import('./index');
    await expect(asUser(admin, (tx) => tx.query('select * from travel_times'))).rejects.toThrow(/permission denied/);
  });
});
