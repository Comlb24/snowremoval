import { asSystem } from '../db';
import { estimateMinutes, getRouting, haversineKm, type LatLng, type RoutingProvider } from '../adapters/routing';
import { log } from '../log';

/** Saved road times are used for this many days, then looked up again (Google's terms allow 30). */
export const TRAVEL_TIME_DAYS = 30;
/** For each stop, real road times are looked up to this many of its closest stops. */
export const NEAREST_STOPS = 5;
const PARALLEL = 6;

/** Points are saved by their coordinates (about 10 cm), so a moved pin is looked up again. */
const key = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const pairKey = (a: LatLng, b: LatLng) => `${key(a)}|${key(b)}`;

async function inParallel<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/**
 * Real driving minutes for these pairs. Saved times younger than 30 days are reused;
 * only the missing ones are asked from the provider (grouped by origin) and saved.
 * Pairs with no road route are left out of the result.
 */
async function roadTimes(provider: RoutingProvider, wanted: [LatLng, LatLng][]): Promise<Map<string, number>> {
  const uniq = new Map<string, [LatLng, LatLng]>();
  for (const [a, b] of wanted) if (key(a) !== key(b)) uniq.set(pairKey(a, b), [a, b]);
  const out = new Map<string, number>();
  if (!uniq.size) return out;
  const origins = [...new Set([...uniq.values()].map(([a]) => key(a)))];
  const saved = await asSystem((tx) =>
    tx.query<{ from_key: string; to_key: string; minutes: number }>(
      `select from_key, to_key, minutes from travel_times
        where from_key = any($1::text[]) and fetched_at > now() - make_interval(days => $2)`,
      [`{${origins.map((o) => `"${o}"`).join(',')}}`, TRAVEL_TIME_DAYS],
    ),
  );
  for (const r of saved) {
    const k = `${r.from_key}|${r.to_key}`;
    if (uniq.has(k)) out.set(k, Number(r.minutes));
  }
  // Ask only for what is missing, one origin at a time with its few destinations.
  const missing = new Map<string, { from: LatLng; to: LatLng[] }>();
  for (const [k, [a, b]] of uniq) {
    if (out.has(k)) continue;
    const g = missing.get(key(a)) ?? { from: a, to: [] };
    g.to.push(b);
    missing.set(key(a), g);
  }
  if (!missing.size || !provider.pairs) return out;
  const fresh: { from: string; to: string; minutes: number }[] = [];
  await inParallel([...missing.values()], PARALLEL, async (g) => {
    const mins = await provider.pairs!(g.from, g.to);
    mins.forEach((m, i) => {
      if (m == null) return;
      out.set(pairKey(g.from, g.to[i]), m);
      fresh.push({ from: key(g.from), to: key(g.to[i]), minutes: m });
    });
  });
  if (fresh.length) {
    await asSystem((tx) =>
      tx.query(
        `insert into travel_times (from_key, to_key, minutes, provider)
         select x.f, x.t, x.m, $2 from jsonb_to_recordset($1::text::jsonb) as x(f text, t text, m real)
         on conflict (from_key, to_key) do update set minutes = excluded.minutes, provider = excluded.provider, fetched_at = now()`,
        [JSON.stringify(fresh.map((r) => ({ f: r.from, t: r.to, m: r.minutes }))), provider.name],
      ),
    );
    log.info(`Road times: ${fresh.length} pair(s) looked up and saved, ${uniq.size - fresh.length} reused or unavailable`);
  }
  return out;
}

/**
 * Driving minutes between every pair of points (index 0 = start).
 * Providers that bill per pair (Google): real times to each point's 5 closest points, saved for 30 days;
 * every other pair is a distance estimate scaled to match the real times on this map.
 * Other providers: their full matrix.
 */
export async function travelMatrix(points: LatLng[]): Promise<{ minutes: number[][]; simulated: boolean }> {
  const provider = getRouting();
  if (!provider.pairs) return { minutes: await provider.matrix(points), simulated: provider.simulated };
  const wanted: [LatLng, LatLng][] = [];
  points.forEach((a, i) => {
    const near = points
      .map((b, j) => ({ j, d: haversineKm(a, b) }))
      .filter(({ j }) => j !== i && key(points[j]) !== key(a))
      .sort((x, y) => x.d - y.d)
      .slice(0, NEAREST_STOPS);
    for (const { j } of near) wanted.push([a, points[j]]);
  });
  const real = await roadTimes(provider, wanted);
  // How much slower real roads are than the distance estimate here (median), for the pairs not looked up.
  const ratios = wanted
    .filter(([a, b]) => real.has(pairKey(a, b)))
    .map(([a, b]) => real.get(pairKey(a, b))! / estimateMinutes(a, b))
    .sort((x, y) => x - y);
  const factor = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 1;
  const minutes = points.map((a) =>
    points.map((b) => (key(a) === key(b) ? 0 : real.get(pairKey(a, b)) ?? Math.round(estimateMinutes(a, b) * factor * 10) / 10)),
  );
  return { minutes, simulated: false };
}

/**
 * Make sure every leg the driver will actually drive has a real road time (start → first stop,
 * then stop → stop). Writes them into `minutes` and returns true when something changed.
 */
export async function useRealLegs(points: LatLng[], order: number[], minutes: number[][]): Promise<boolean> {
  const provider = getRouting();
  if (!provider.pairs || order.length === 0) return false;
  const seq = [0, ...order];
  const legs: [number, number][] = [];
  for (let i = 1; i < seq.length; i++) legs.push([seq[i - 1], seq[i]]);
  const real = await roadTimes(provider, legs.map(([a, b]) => [points[a], points[b]]));
  let changed = false;
  for (const [a, b] of legs) {
    const m = real.get(pairKey(points[a], points[b]));
    if (m != null && minutes[a][b] !== m) { minutes[a][b] = m; changed = true; }
  }
  return changed;
}

/** Delete saved road times older than 30 days, and the copies kept on finished routes. */
export async function purgeOldTravelTimes() {
  await asSystem(async (tx) => {
    await tx.query(`delete from travel_times where fetched_at < now() - make_interval(days => $1)`, [TRAVEL_TIME_DAYS]);
    await tx.query(
      `update routes set travel_matrix = null
        where travel_matrix is not null and not matrix_simulated and status in ('completed', 'cancelled')
          and updated_at < now() - make_interval(days => $1)`,
      [TRAVEL_TIME_DAYS],
    );
  });
}
