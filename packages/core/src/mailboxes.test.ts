import { describe, expect, it } from 'vitest';
import { areaNames, mailboxPlace, parseWktPoint, previewMailboxRows, splitByArea } from './index';

describe('mailbox sheet', () => {
  it('reads WKT points (longitude first)', () => {
    expect(parseWktPoint('POINT (-64.8188909 46.1098184)')).toEqual({ lat: 46.1098184, lng: -64.8188909 });
    expect(parseWktPoint('nope')).toBeNull();
  });

  it('accepts the Canada Post headers and keeps office columns', () => {
    const p = previewMailboxRows([
      ['WKT', 'Site', 'FSA', 'Address', 'City', 'boulevard', 'parking', 'Latitude', 'Longitude'],
      ['POINT (-64.8 46.1)', 'e1c3108', 'E1C', 'AT 9 BRUN CRT', 'MONCTON', 'N', 'STD', '46.109818400000002', '-64.8188909'],
    ]);
    expect(p.validCount).toBe(1);
    expect(p.rows[0]).toMatchObject({ siteId: 'E1C3108', lat: 46.1098184, lng: -64.8188909, extra: { FSA: 'E1C', City: 'MONCTON', Boulevard: 'N', Parking: 'STD' } });
  });

  it('warns when latitude and longitude look swapped', () => {
    const p = previewMailboxRows([['Site', 'Latitude', 'Longitude'], ['E1C1', '-64.8', '46.1']]);
    expect(p.rows[0].warnings).toContain('Location is outside Canada — check latitude and longitude');
  });

  it('adds the city to the place text once', () => {
    expect(mailboxPlace('AT 9 BRUN CRT', { City: 'MONCTON' })).toBe('AT 9 BRUN CRT, MONCTON');
    expect(mailboxPlace('AT 9 BRUN CRT MONCTON', { City: 'MONCTON' })).toBe('AT 9 BRUN CRT MONCTON');
  });
});

describe('split by area', () => {
  // Start at 0 on a line; stops at -10..-1 (west) and 1..10 (east). Minutes = distance.
  const xs = [0, ...Array.from({ length: 10 }, (_, i) => -(i + 1)), ...Array.from({ length: 10 }, (_, i) => i + 1)];
  const m = xs.map((a) => xs.map((b) => Math.abs(a - b)));
  const service = xs.slice(1).map(() => 5);

  it('gives each driver one side, balanced by time, with every stop exactly once', () => {
    const s = splitByArea(m, service, 2);
    expect(s.groups).toHaveLength(2);
    expect(s.groups.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const sides = s.groups.map((g) => new Set(g.map((i) => Math.sign(xs[i]))));
    expect(sides.every((x) => x.size === 1)).toBe(true);
    expect(Math.abs(s.minutes[0] - s.minutes[1])).toBeLessThanOrEqual(10);
  });

  it('one driver gets everything; more drivers than stops is capped', () => {
    expect(splitByArea(m, service, 1).groups[0]).toHaveLength(20);
    expect(splitByArea(m.slice(0, 3).map((r) => r.slice(0, 3)), [5, 5], 5).groups).toHaveLength(2);
  });

  it('names areas by direction, or by number when two would match', () => {
    expect(areaNames([[{ lat: 46, lng: -65 }], [{ lat: 46, lng: -64 }]])).toEqual(['West', 'East']);
    expect(areaNames([[{ lat: 46, lng: -65 }], [{ lat: 46, lng: -64.9 }], [{ lat: 46, lng: -64 }]])).toEqual(['Area 1', 'Area 2', 'Area 3']);
  });
});
