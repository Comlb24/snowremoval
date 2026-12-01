import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { addMinutes, localDate } from '@snow/core';
import {
  setConfig, loadConfig, useMemoryDb, asSystem, seedDemoData, DEMO,
  importMailboxes, previewMailboxImport, listMailboxes, getMailbox, createMailbox, updateMailbox, setMailboxActive,
  listClients, listProperties, clientOptions, listActiveProperties,
  createMailboxRoutes, createDraftRoute, setRouteStatus, getRouteDetail, getRouteGroup, moveStopsToRoute, addStops,
  driverRoute, myRoutes, sendOnMyWay, sendManualMessage, runSchedulerTick, recordStopUpdate, readXlsxRows,
  type SessionUser,
} from './index';

const admin: SessionUser = { id: DEMO.admin, role: 'admin' };
const dana: SessionUser = { id: DEMO.driver1, role: 'driver' };
const sam: SessionUser = { id: DEMO.driver2, role: 'driver' };
const enc = (s: string) => new TextEncoder().encode(s);
const count = async (sql: string, p: unknown[] = []) => (await asSystem((tx) => tx.query<{ n: number }>(sql, p)))[0].n;

// Six boxes spread east and west of a middle point, like the Canada Post sheet.
const SHEET = [
  'WKT,Site,FSA,Address,City,boulevard,parking,Latitude,Longitude',
  '"POINT (-64.8188909 46.1098184)",E1C3108,E1C,AT 9 BRUN CRT,MONCTON,N,STD,46.1098184,-64.8188909',
  '"POINT (-64.8223871 46.1094594)",E1C3105,E1C,ACROSS 101 MILLER DR,MONCTON,N,STD,46.1094594,-64.8223871',
  '"POINT (-64.8270965 46.1104969)",E1C3194,E1C,ACROSS 70 WINDEMERE DR,MONCTON,N,STD,46.1104969,-64.8270965',
  '"POINT (-64.7714113 46.0937399)",E1C3189,E1C,ACROSS 11 GODFREY LANE,MONCTON,N,STD,46.0937399,-64.7714113',
  '"POINT (-64.7745780 46.0972774)",E1C3179,E1C,ACROSS 43 FERGUS ST,MONCTON,N,STD,46.0972774,-64.774578',
  // No latitude/longitude columns filled: the WKT point is used instead.
  '"POINT (-64.7813108 46.0953018)",E1C3182,E1C,ACROSS 17 CLARK ST,MONCTON,N,STD,,',
].join('\n');

let tomorrow = '';
const base = () => ({ serviceDate: tomorrow, plannedStartTime: '08:00', startAddress: 'Yard', startLat: 46.1, startLng: -64.8 });
const boxIds = async () => (await listActiveProperties(admin, 'mailbox')).map((p: any) => p.id as string);

beforeAll(async () => {
  setConfig(loadConfig({ APP_ENV: 'test', AUTO_MESSAGES: 'on', LOCAL_STORAGE_DIR: `/tmp/snow-test-mail-${process.pid}` } as any));
  await useMemoryDb();
  await seedDemoData();
  tomorrow = localDate(addMinutes(new Date(), 24 * 60), 'America/Moncton');
}, 60_000);

/** Smallest valid .xlsx (stored, not compressed): enough for the reader. */
function tinyXlsx(rows: string[][]): Uint8Array {
  const strings: string[] = [];
  const sheet = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => {
    const ref = `${String.fromCharCode(65 + j)}${i + 1}`;
    if (/^-?\d+(\.\d+)?$/.test(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    strings.push(v);
    return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
  }).join('')}</row>`).join('');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const files: [string, string][] = [
    ['xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/sharedStrings.xml', `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`],
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${sheet}</sheetData></worksheet>`],
  ];
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const data = Buffer.from(body);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(0, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(cd, n);
    offset += local.length + n.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cdBuf, end]));
}

describe('mailbox import', () => {
  it('reads an Excel file', () => {
    const rows = readXlsxRows(tinyXlsx([['Site', 'Address', 'Latitude', 'Longitude'], ['E1C9001', 'AT 1 A & B ST', '46.1', '-64.8']]));
    expect(rows).toEqual([['Site', 'Address', 'Latitude', 'Longitude'], ['E1C9001', 'AT 1 A & B ST', '46.1', '-64.8']]);
  });

  it('previews, then imports every box under one internal Canada Post owner', async () => {
    const p = await previewMailboxImport(admin, enc(SHEET));
    expect(p.headerErrors).toEqual([]);
    expect(p.newCount).toBe(6);
    const r = await importMailboxes(admin, enc(SHEET));
    expect(r).toMatchObject({ created: 6, updated: 0, unchanged: 0, invalid: 0 });
    const boxes = await listMailboxes(admin);
    expect(boxes).toHaveLength(6);
    const clark = boxes.find((b: any) => b.site_id === 'E1C3182');
    expect(clark).toMatchObject({ address: 'ACROSS 17 CLARK ST', lat: 46.0953018, lng: -64.7813108, service_minutes: 5 });
    expect(clark.extra).toMatchObject({ City: 'MONCTON', FSA: 'E1C', Parking: 'STD' });
    expect(await count(`select count(distinct client_id)::int as n from properties where kind = 'mailbox'`)).toBe(1);
    expect(await count(`select count(*)::int as n from clients where internal and opted_out`)).toBe(1);
    expect(await count(`select count(*)::int as n from client_contacts cc join clients c on c.id = cc.client_id where c.internal`)).toBe(0);
  });

  it('re-importing updates by site ID and never duplicates', async () => {
    const changed = SHEET.replace('AT 9 BRUN CRT', 'AT 11 BRUN CRT');
    const p = await previewMailboxImport(admin, enc(changed));
    expect([p.newCount, p.updateCount, p.sameCount]).toEqual([0, 1, 5]);
    const r = await importMailboxes(admin, enc(changed));
    expect(r).toMatchObject({ created: 0, updated: 1, unchanged: 5 });
    expect(await listMailboxes(admin, { show: 'all' })).toHaveLength(6);
    expect((await listMailboxes(admin, { q: 'E1C3108' }))[0].address).toBe('AT 11 BRUN CRT');
  });

  it('flags bad rows and reports boxes missing from the file', async () => {
    const bad = ['Site,Address,Latitude,Longitude', 'E1C3108,AT 11 BRUN CRT,46.1098184,-64.8188909', 'E1C3108,DUPLICATE,46.1,-64.8', ',NO ID,46.1,-64.8', 'E1C7777,NO GPS,,'].join('\n');
    const p = await previewMailboxImport(admin, enc(bad));
    expect(p.rows.map((r) => r.errors[0] ?? null)).toEqual([null, 'Same site ID as line 2', 'Site ID is missing', 'Location is missing']);
    expect(p.missingFromFile).toHaveLength(5);
    await expect(previewMailboxImport(admin, enc('Name,Phone\nx,y'))).resolves.toMatchObject({ headerErrors: expect.arrayContaining(['Missing column: Site']) });
  });

  it('admins can add, edit and deactivate a box; site IDs stay unique', async () => {
    const id = await createMailbox(admin, { siteId: 'e1c9999', address: 'NEAR 1 TEST ST', lat: 46.09, lng: -64.79 });
    const { box } = (await getMailbox(admin, id))!;
    expect(box).toMatchObject({ site_id: 'E1C9999', kind: 'mailbox', service_minutes: 5 });
    await expect(createMailbox(admin, { siteId: 'E1C9999', address: 'AGAIN', lat: 46, lng: -64 })).rejects.toThrow(/already uses/);
    await updateMailbox(admin, id, { siteId: 'E1C9999', address: 'NEAR 1 TEST ST', lat: 46.09, lng: -64.79, instructions: 'Snowbank side', serviceMinutes: 7, active: true });
    expect((await getMailbox(admin, id))!.box).toMatchObject({ instructions: 'Snowbank side', service_minutes: 7 });
    await setMailboxActive(admin, id, false);
    expect(await boxIds()).not.toContain(id);
    await expect(createMailbox(dana, { siteId: 'X1', address: 'x', lat: 1, lng: 1 })).rejects.toThrow(/access/);
  });
});

describe('mailboxes stay out of client work', () => {
  it('Canada Post is not a client and mailboxes are not properties in the lists', async () => {
    expect((await listClients(admin)).some((c: any) => c.name === 'Canada Post')).toBe(false);
    expect((await clientOptions(admin)).some((c) => c.name === 'Canada Post')).toBe(false);
    expect((await listProperties(admin)).some((p: any) => p.kind === 'mailbox')).toBe(false);
  });

  it('a route cannot mix homes and mailboxes', async () => {
    const home = (await listActiveProperties(admin, 'home'))[0].id;
    const box = (await boxIds())[0];
    await expect(createDraftRoute(admin, { ...base(), driverId: DEMO.driver1, propertyIds: [home, box] })).rejects.toThrow(/homes or mailboxes/);
  });
});

describe('mailbox routes', () => {
  let groupId = '';
  let routeIds: string[] = [];

  it('splits the boxes by area between two drivers, with no overlap', async () => {
    const ids = await boxIds();
    const r = await createMailboxRoutes(admin, { ...base(), driverIds: [DEMO.driver1, DEMO.driver2], propertyIds: ids });
    expect(r.routeIds).toHaveLength(2);
    groupId = r.groupId!;
    routeIds = r.routeIds;
    const group = (await getRouteGroup(admin, groupId))!;
    expect(group.map((g: any) => g.kind)).toEqual(['mailboxes', 'mailboxes']);
    expect(group.reduce((a: number, g: any) => a + g.stop_count, 0)).toBe(ids.length);
    expect(group.every((g: any) => g.stop_count >= 2)).toBe(true);
    // East and west boxes are far apart, so each driver gets one side.
    expect(group.map((g: any) => g.name).sort()).toEqual(['Canada Post – East', 'Canada Post – West']);
    const stops = await asSystem((tx) => tx.query<{ property_id: string }>(`select property_id from route_stops where route_id = any($1::uuid[])`, [`{${routeIds.join(',')}}`]));
    expect(new Set(stops.map((s) => s.property_id)).size).toBe(ids.length);
  });

  it('a mailbox route accepts only mailboxes', async () => {
    const home = (await listActiveProperties(admin, 'home'))[0].id;
    await expect(addStops(admin, routeIds[0], [home])).rejects.toThrow(/Only mailboxes/);
  });

  it('publishing schedules no messages, even with automatic messages on', async () => {
    for (const id of routeIds) await setRouteStatus(admin, id, 'publish');
    await runSchedulerTick();
    expect(await count(`select count(*)::int as n from notifications where route_id = any($1::uuid[])`, [`{${routeIds.join(',')}}`])).toBe(0);
  });

  it('drivers see only their own part, with box IDs and no phone button data', async () => {
    const mine = (await myRoutes(dana)).filter((r: any) => r.kind === 'mailboxes');
    expect(mine).toHaveLength(1);
    const r = (await driverRoute(dana, mine[0].id))!;
    expect(r.route).toMatchObject({ kind: 'mailboxes' });
    expect(r.stops.every((s: any) => s.kind === 'mailbox' && /^E1C\d+$/.test(s.site_id) && s.city === 'MONCTON')).toBe(true);
    expect(await sendOnMyWay(dana, r.stops[0].id)).toEqual({ result: 'not_applicable' });
    const res = await sendManualMessage(admin, { target: { type: 'route', routeId: mine[0].id }, body: 'Test' });
    expect(res.queued).toBe(0);
    expect(await count(`select count(*)::int as n from notifications where route_id = $1`, [mine[0].id])).toBe(0);
  });

  it('pending stops can move to the other driver; started ones cannot', async () => {
    const danaRoute = (await myRoutes(dana)).find((r: any) => r.kind === 'mailboxes')!.id;
    const samRoute = (await myRoutes(sam)).find((r: any) => r.kind === 'mailboxes')!.id;
    const { stops, moveTargets } = (await getRouteDetail(admin, danaRoute))!;
    expect(moveTargets.map((m: any) => m.id)).toEqual([samRoute]);
    const active = stops.filter((s: any) => s.status !== 'removed');
    await recordStopUpdate(dana, { clientUuid: randomUUID(), stopId: active[0].id, status: 'in_progress', occurredAt: new Date().toISOString() });
    await expect(moveStopsToRoute(admin, danaRoute, [active[0].id], samRoute)).rejects.toThrow(/not started/);
    const before = (await driverRoute(sam, samRoute))!.stops.length;
    const r = await moveStopsToRoute(admin, danaRoute, [active[1].id], samRoute);
    expect(r.moved).toBe(1);
    expect((await driverRoute(sam, samRoute))!.stops.length).toBe(before + 1);
    expect((await driverRoute(dana, danaRoute))!.stops.map((s: any) => s.id)).not.toContain(active[1].id);
    const group = (await getRouteGroup(admin, groupId))!;
    expect(group.reduce((a: number, g: any) => a + g.stop_count, 0)).toBe((await boxIds()).length);
  });

  it('mailbox history shows the visit', async () => {
    const box = (await listMailboxes(admin))[0];
    const { history } = (await getMailbox(admin, box.id))!;
    expect(history.length).toBeGreaterThanOrEqual(1);
    expect(history[0]).toHaveProperty('driver_name');
  });
});
