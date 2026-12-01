import { z } from 'zod';
import { suggestOrder } from './ordering';

/** Minutes a driver spends at one mailbox unless set otherwise. */
export const MAILBOX_DEFAULT_MINUTES = 5;
/** Name of the internal client that owns every mailbox. */
export const MAILBOX_OWNER_NAME = 'Canada Post';

export const PROPERTY_KINDS = ['home', 'mailbox'] as const;
export type PropertyKind = (typeof PROPERTY_KINDS)[number];
export const ROUTE_KINDS = ['homes', 'mailboxes'] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

const siteIdSchema = z
  .string()
  .trim()
  .min(2, 'Site ID is required')
  .max(40, 'Site ID is too long')
  .regex(/^[A-Za-z0-9-]+$/, 'Site ID can use only letters, numbers and dashes')
  .transform((s) => s.toUpperCase());

export const mailboxInputSchema = z.object({
  siteId: siteIdSchema,
  /** Where the box is, e.g. "ACROSS 101 GROSS AVE". Shown to the driver. */
  address: z.string().trim().min(3, 'Describe where the box is').max(240),
  lat: z.coerce.number({ message: 'Latitude must be a number' }).min(-90).max(90),
  lng: z.coerce.number({ message: 'Longitude must be a number' }).min(-180).max(180),
  instructions: z.string().trim().max(1000).default(''),
  serviceMinutes: z.coerce.number().int().min(1, 'At least 1 minute').max(480).default(MAILBOX_DEFAULT_MINUTES),
  active: z.boolean().default(true),
  extra: z.record(z.string(), z.string()).default({}),
});
export type MailboxInput = z.infer<typeof mailboxInputSchema>;

/** New mailbox route(s): one per driver, the boxes split between them by area. */
export const mailboxRoutesSchema = z.object({
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  plannedStartTime: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a start time'),
  driverIds: z.array(z.uuid()).min(1, 'Pick at least one driver').max(8, 'Pick at most 8 drivers').refine((a) => new Set(a).size === a.length, 'Each driver can be picked once'),
  startAddress: z.string().trim().min(3, 'Enter a start location'),
  startLat: z.coerce.number(),
  startLng: z.coerce.number(),
  propertyIds: z.array(z.uuid()).min(1, 'Pick at least one mailbox'),
});
export type MailboxRoutesInput = z.infer<typeof mailboxRoutesSchema>;

export interface MailboxImportRow {
  line: number;
  siteId: string;
  address: string;
  lat: number | null;
  lng: number | null;
  /** City, FSA and other sheet columns, kept as office information. */
  extra: Record<string, string>;
  errors: string[];
  warnings: string[];
}

export interface MailboxImportPreview {
  rows: MailboxImportRow[];
  headerErrors: string[];
  validCount: number;
}

const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const SITE_HEADERS = ['site', 'site_id', 'siteid', 'box', 'box_id', 'mailbox', 'mailbox_id', 'id'];
const ADDRESS_HEADERS = ['address', 'location', 'description', 'desc'];
const LAT_HEADERS = ['latitude', 'lat', 'y'];
const LNG_HEADERS = ['longitude', 'lng', 'lon', 'long', 'x'];
const NOTES_HEADERS = ['notes', 'instructions', 'driver_notes'];
const MINUTES_HEADERS = ['minutes', 'service_minutes'];
/** Columns kept as office information when present. */
const EXTRA_HEADERS: Record<string, string> = { city: 'City', fsa: 'FSA', boulevard: 'Boulevard', parking: 'Parking' };

/** "POINT (-64.81 46.10)" → { lat: 46.10, lng: -64.81 } */
export function parseWktPoint(s: string): { lat: number; lng: number } | null {
  const m = /^\s*POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)\s*$/i.exec(s);
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null;
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;

/**
 * Check rows from the Canada Post sheet (first row = headers).
 * Needs a site ID and a location (latitude/longitude columns, or a WKT "POINT (lng lat)" column).
 */
export function previewMailboxRows(table: string[][]): MailboxImportPreview {
  const rows = table.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
  if (!rows.length) return { rows: [], headerErrors: ['The file is empty'], validCount: 0 };
  const header = rows[0].map((h) => norm(String(h ?? '')));
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iSite = col(SITE_HEADERS);
  const iAddr = col(ADDRESS_HEADERS);
  const iLat = col(LAT_HEADERS);
  const iLng = col(LNG_HEADERS);
  const iWkt = col(['wkt', 'geometry', 'point']);
  const iNotes = col(NOTES_HEADERS);
  const iMin = col(MINUTES_HEADERS);
  const headerErrors: string[] = [];
  if (iSite < 0) headerErrors.push('Missing column: Site');
  if ((iLat < 0 || iLng < 0) && iWkt < 0) headerErrors.push('Missing columns: Latitude and Longitude');
  if (headerErrors.length) return { rows: [], headerErrors, validCount: 0 };

  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  const seen = new Map<string, number>();
  const out: MailboxImportRow[] = rows.slice(1).map((r, n) => {
    const line = n + 2;
    const errors: string[] = [];
    const warnings: string[] = [];
    const rawSite = get(r, iSite);
    const site = siteIdSchema.safeParse(rawSite);
    const siteId = site.success ? site.data : rawSite;
    if (!rawSite) errors.push('Site ID is missing');
    else if (!site.success) errors.push(site.error.issues[0].message);
    else if (seen.has(siteId)) errors.push(`Same site ID as line ${seen.get(siteId)}`);
    if (site.success && !seen.has(siteId)) seen.set(siteId, line);

    let lat: number | null = null;
    let lng: number | null = null;
    const latS = get(r, iLat);
    const lngS = get(r, iLng);
    if (latS && lngS) {
      lat = Number(latS);
      lng = Number(lngS);
    } else {
      const p = parseWktPoint(get(r, iWkt));
      if (p) ({ lat, lng } = p);
    }
    if (lat === null || lng === null) {
      errors.push('Location is missing');
      lat = lng = null;
    } else if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      errors.push('Location is not valid');
      lat = lng = null;
    } else {
      lat = round7(lat);
      lng = round7(lng);
      // Every Canadian mailbox is north of the equator and west of Greenwich: catches swapped columns.
      if (lat < 40 || lat > 84 || lng > -50 || lng < -142) warnings.push('Location is outside Canada — check latitude and longitude');
    }

    let address = get(r, iAddr);
    if (address.length < 3) {
      address = siteId ? `Mailbox ${siteId}` : '';
      warnings.push('No location description');
    }
    const extra: Record<string, string> = {};
    header.forEach((h, i) => {
      const label = EXTRA_HEADERS[h];
      const v = get(r, i);
      if (label && v) extra[label] = v;
    });
    const notes = get(r, iNotes);
    if (notes) extra.Notes = notes;
    const minutes = get(r, iMin);
    if (minutes) extra.Minutes = minutes;
    return { line, siteId, address, lat, lng, extra, errors, warnings };
  });
  return { rows: out, headerErrors, validCount: out.filter((r) => !r.errors.length).length };
}

/** Text shown with a mailbox, e.g. "ACROSS 101 GROSS AVE, MONCTON". */
export function mailboxPlace(address: string, extra?: Record<string, string> | null) {
  const city = extra?.City;
  return city && !address.toUpperCase().includes(city.toUpperCase()) ? `${address}, ${city}` : address;
}

export interface AreaSplit {
  /** Stop indexes (1..n, as in the matrix) for each driver, in a good visiting order. */
  groups: number[][];
  /** Estimated minutes for each group: drive from the start + driving between stops + time at stops. */
  minutes: number[];
}

/**
 * Split the stops of one area between several drivers.
 * matrix[i][j] = drive minutes; index 0 is the start, 1..n are stops. service[i-1] = minutes at stop i.
 * Method: plan one efficient tour through every stop, then cut it into `parts` pieces in a row.
 * Pieces of a good tour stay close together, so each driver gets their own part of the map.
 * The cuts are placed so the longest piece is as short as possible (balanced by time, not by count).
 */
export function splitByArea(matrix: number[][], service: number[], parts: number): AreaSplit {
  const n = matrix.length - 1;
  const k = Math.max(1, Math.min(parts, n));
  if (n === 0) return { groups: [], minutes: [] };
  const tour = suggestOrder(matrix);
  // cost(a, b): a piece made of tour[a..b] (inclusive), driven from the start.
  const cost = (a: number, b: number) => {
    let c = matrix[0][tour[a]] + service[tour[a] - 1];
    for (let i = a + 1; i <= b; i++) c += matrix[tour[i - 1]][tour[i]] + service[tour[i] - 1];
    return c;
  };
  // best[p][i]: smallest possible longest piece when the first i tour stops go to p drivers.
  const best: number[][] = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let p = 1; p <= k; p++) {
    for (let i = p; i <= n - (k - p); i++) {
      for (let j = p - 1; j < i; j++) {
        if (best[p - 1][j] === Infinity) continue;
        const v = Math.max(best[p - 1][j], cost(j, i - 1));
        if (v < best[p][i]) { best[p][i] = v; cut[p][i] = j; }
      }
    }
  }
  const pieces: number[][] = [];
  let i = n;
  for (let p = k; p >= 1; p--) {
    const j = cut[p][i];
    pieces.unshift(tour.slice(j, i));
    i = j;
  }
  // Re-plan each piece on its own: the best order for one driver can differ from the shared tour.
  const groups = pieces.map((piece) => {
    const keys = [0, ...piece];
    const sub = keys.map((a) => keys.map((b) => matrix[a][b]));
    return suggestOrder(sub).map((x) => piece[x - 1]);
  });
  const minutes = groups.map((g) => {
    let c = 0;
    let prev = 0;
    for (const s of g) { c += matrix[prev][s] + service[s - 1]; prev = s; }
    return c;
  });
  return { groups, minutes };
}

/**
 * Short names for the areas of a split ("North", "South", "East", "West"), from where each group sits
 * compared with the middle of all stops. Falls back to "Area 1", "Area 2" when two would share a name.
 */
export function areaNames(points: { lat: number; lng: number }[][]): string[] {
  if (points.length <= 1) return points.map(() => '');
  const all = points.flat();
  const mid = { lat: all.reduce((a, p) => a + p.lat, 0) / all.length, lng: all.reduce((a, p) => a + p.lng, 0) / all.length };
  const kmLng = Math.cos((mid.lat * Math.PI) / 180);
  const names = points.map((g) => {
    const c = { lat: g.reduce((a, p) => a + p.lat, 0) / g.length, lng: g.reduce((a, p) => a + p.lng, 0) / g.length };
    const dy = c.lat - mid.lat;
    const dx = (c.lng - mid.lng) * kmLng;
    if (Math.abs(dy) < 1e-9 && Math.abs(dx) < 1e-9) return 'Centre';
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'East' : 'West';
    return dy > 0 ? 'North' : 'South';
  });
  return new Set(names).size === names.length ? names : names.map((_, i) => `Area ${i + 1}`);
}
