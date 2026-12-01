import { createHash } from 'node:crypto';
import { config } from '../env';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface GeocodeResult extends LatLng {
  label: string;
  source: 'geocoded' | 'simulated';
}

export interface RoutingProvider {
  name: 'mock' | 'mapbox' | 'google';
  /** True when results are not real road data. The UI must label these as simulated. */
  simulated: boolean;
  geocode(address: string): Promise<GeocodeResult | null>;
  /** Driving minutes between every pair of points. matrix[i][j] = i -> j. */
  matrix(points: LatLng[]): Promise<number[][]>;
  /**
   * Driving minutes from one origin to a few destinations (null when there is no road route).
   * Providers that bill per pair offer this, so the app can ask only for nearby pairs and save them.
   */
  pairs?(origin: LatLng, destinations: LatLng[]): Promise<(number | null)[]>;
}

const MONCTON = { lat: 46.0878, lng: -64.7782 };

export function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * Development routing. NOT real road data: it makes up coordinates near Moncton and estimates
 * driving time from distance × 1.4 (road detour factor) at 35 km/h plus 2 minutes per leg.
 * Everything it produces is flagged `simulated`.
 */
export const mockRouting: RoutingProvider = {
  name: 'mock',
  simulated: true,
  async geocode(address) {
    const h = createHash('sha256').update(address.trim().toLowerCase()).digest();
    const dLat = ((h[0] << 8) + h[1]) / 65535 - 0.5; // -0.5..0.5
    const dLng = ((h[2] << 8) + h[3]) / 65535 - 0.5;
    return { lat: +(MONCTON.lat + dLat * 0.12).toFixed(6), lng: +(MONCTON.lng + dLng * 0.18).toFixed(6), label: address.trim(), source: 'simulated' };
  },
  async matrix(points) {
    return points.map((a) => points.map((b) => (a === b ? 0 : estimateMinutes(a, b))));
  },
};

/** Rough driving minutes from distance alone: × 1.4 for road detours, at 35 km/h, plus 2 minutes per leg. */
export function estimateMinutes(a: LatLng, b: LatLng) {
  return Math.round(((haversineKm(a, b) * 1.4) / 35) * 60 + 2);
}

/**
 * Google Routes API (Compute Route Matrix, driving, no live traffic: the "Essentials" price) and
 * Geocoding API. Needs a server key with both APIs turned on (not the browser key, which only works
 * from your web pages).
 */
export function googleRouting(key: string): RoutingProvider {
  const point = (p: LatLng) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });
  async function pairs(origin: LatLng, destinations: LatLng[]): Promise<(number | null)[]> {
    if (!destinations.length) return [];
    const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,condition' },
      body: JSON.stringify({ origins: [point(origin)], destinations: destinations.map(point), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Road time lookup failed (${res.status})${/API_KEY|PERMISSION|not been used|disabled/i.test(detail) ? ': check that the Routes API is turned on for the Google server key' : ''}`);
    }
    const body: any[] = await res.json();
    const out: (number | null)[] = destinations.map(() => null);
    for (const e of body) {
      if (e.condition !== 'ROUTE_EXISTS' || typeof e.duration !== 'string') continue;
      out[e.destinationIndex ?? 0] = Math.round((parseFloat(e.duration) / 60) * 10) / 10;
    }
    return out;
  }
  return {
    name: 'google',
    simulated: false,
    async geocode(address) {
      const start = config().defaultStart;
      const u = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      u.searchParams.set('address', address.slice(0, 256));
      u.searchParams.set('components', 'country:CA');
      u.searchParams.set('bounds', `${start.lat - 0.5},${start.lng - 0.7}|${start.lat + 0.5},${start.lng + 0.7}`);
      u.searchParams.set('key', key);
      const res = await fetch(u);
      if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
      const body: any = await res.json();
      if (body.status === 'ZERO_RESULTS') return null;
      if (body.status !== 'OK') throw new Error(`Address lookup failed (${body.status}${body.status === 'REQUEST_DENIED' ? ': check that the Geocoding API is turned on for the Google server key' : ''})`);
      const r = body.results[0];
      return { lat: r.geometry.location.lat, lng: r.geometry.location.lng, label: String(r.formatted_address).replace(/, Canada$/, ''), source: 'geocoded' };
    },
    pairs,
    // Full matrix (only used if a caller asks for every pair): one origin at a time.
    async matrix(points) {
      const out: number[][] = [];
      for (const [i, p] of points.entries()) {
        const row = await pairs(p, points);
        out.push(row.map((m, j) => (i === j ? 0 : m ?? estimateMinutes(p, points[j]))));
      }
      return out;
    },
  };
}

/** Mapbox Geocoding v6 + Matrix API (mapbox/driving, max 25 coordinates per request). */
export function mapboxRouting(token: string): RoutingProvider {
  const base = 'https://api.mapbox.com';
  return {
    name: 'mapbox',
    simulated: false,
    async geocode(address) {
      const start = config().defaultStart;
      const u = new URL(`${base}/search/geocode/v6/forward`);
      u.searchParams.set('q', address.slice(0, 256));
      u.searchParams.set('country', 'ca');
      u.searchParams.set('limit', '1');
      u.searchParams.set('proximity', `${start.lng},${start.lat}`);
      u.searchParams.set('access_token', token);
      const res = await fetch(u);
      if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
      const body: any = await res.json();
      const f = body.features?.[0];
      if (!f) return null;
      const [lng, lat] = f.geometry.coordinates;
      const label = f.properties?.full_address ?? [f.properties?.name, f.properties?.place_formatted].filter(Boolean).join(', ');
      return { lat, lng, label, source: 'geocoded' };
    },
    async matrix(points) {
      const n = points.length;
      const out: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
      const BLOCK = 12; // 12 sources + 12 destinations = 24 coordinates per request (limit 25)
      for (let si = 0; si < n; si += BLOCK) {
        for (let di = 0; di < n; di += BLOCK) {
          const src = range(si, Math.min(n, si + BLOCK));
          const dst = range(di, Math.min(n, di + BLOCK));
          const ids = Array.from(new Set([...src, ...dst]));
          const coords = ids.map((i) => `${points[i].lng},${points[i].lat}`).join(';');
          const u = new URL(`${base}/directions-matrix/v1/mapbox/driving/${coords}`);
          u.searchParams.set('annotations', 'duration');
          u.searchParams.set('sources', src.map((i) => ids.indexOf(i)).join(';'));
          u.searchParams.set('destinations', dst.map((i) => ids.indexOf(i)).join(';'));
          u.searchParams.set('access_token', token);
          const res = await fetch(u);
          if (!res.ok) throw new Error(`Travel time lookup failed (${res.status})`);
          const body: any = await res.json();
          if (body.code !== 'Ok') throw new Error(`Travel time lookup failed (${body.code})`);
          src.forEach((s, a) =>
            dst.forEach((d, b) => {
              const sec = body.durations[a][b];
              if (sec == null) throw new Error('No driving route between two stops. Check the addresses.');
              out[s][d] = Math.round((sec / 60) * 10) / 10;
            }),
          );
        }
      }
      return out;
    },
  };
}

function range(a: number, b: number) {
  return Array.from({ length: b - a }, (_, i) => a + i);
}

let override: RoutingProvider | null = null;
/** For tests: use this provider instead of the configured one (null to reset). */
export function setRoutingProvider(p: RoutingProvider | null) {
  override = p;
}

export function getRouting(): RoutingProvider {
  if (override) return override;
  const c = config();
  if (c.routingMode === 'google' && c.googleRoutesKey) return googleRouting(c.googleRoutesKey);
  return c.routingMode === 'mapbox' && c.mapboxToken ? mapboxRouting(c.mapboxToken) : mockRouting;
}
