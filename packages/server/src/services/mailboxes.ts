import { MAILBOX_OWNER_NAME, mailboxInputSchema, parseCsv, previewMailboxRows, type MailboxImportPreview } from '@snow/core';
import { asUser, type SessionUser, type Tx } from '../db';
import { requireRole } from '../auth';
import { isZip, readXlsxRows } from '../xlsx';
import { setPropertyActive } from './clients';

/**
 * The internal client that owns every mailbox. Created on first use.
 * It has no contact details and is marked opted out, so no message can ever be sent for a mailbox.
 */
export async function mailboxOwnerId(tx: Tx): Promise<string> {
  const [found] = await tx.query<{ id: string }>(`select id from clients where internal order by created_at limit 1`);
  if (found) return found.id;
  const [row] = await tx.query<{ id: string }>(
    `insert into clients (name, internal, opted_out, opted_out_at) values ($1, true, true, now()) returning id`,
    [MAILBOX_OWNER_NAME],
  );
  return row.id;
}

/** Mailboxes tab: every box with when it was last cleared. */
export async function listMailboxes(user: SessionUser, opts: { q?: string; show?: 'active' | 'inactive' | 'all' } = {}) {
  requireRole(user, 'admin');
  const q = (opts.q ?? '').trim();
  const show = opts.show ?? 'active';
  return asUser(user, (tx) =>
    tx.query<any>(
      `select p.id, p.site_id, p.address, p.lat, p.lng, p.active, p.service_minutes, p.instructions, p.extra,
              (select max(v.completed_at) from visits v where v.property_id = p.id and v.status = 'completed') as last_done
         from properties p
        where p.kind = 'mailbox'
          and ($1 = '' or p.site_id ilike '%' || $1 || '%' or p.address ilike '%' || $1 || '%')
          and ($2 = 'all' or ($2 = 'active') = p.active)
        order by p.site_id`,
      [q, show],
    ),
  );
}

export async function mailboxCounts(user: SessionUser) {
  requireRole(user, 'admin');
  const [r] = await asUser(user, (tx) =>
    tx.query<{ active: number; inactive: number }>(
      `select count(*) filter (where active)::int as active, count(*) filter (where not active)::int as inactive from properties where kind = 'mailbox'`,
    ),
  );
  return r;
}

/** One mailbox and its service history (date, driver, result, photos). */
export async function getMailbox(user: SessionUser, id: string) {
  requireRole(user, 'admin');
  return asUser(user, async (tx) => {
    const [box] = await tx.query<any>(`select p.* from properties p where p.id = $1 and p.kind = 'mailbox'`, [id]);
    if (!box) return null;
    const history = await tx.query<any>(
      `select s.id as stop_id, s.status, s.finished_at, s.started_at, r.id as route_id, r.name as route_name, r.service_date::text as service_date,
              d.full_name as driver_name, v.note, v.block_reason, coalesce(v.photo_count, 0)::int as photo_count,
              (select json_agg(ph.id order by ph.created_at) from visit_photos ph where ph.route_stop_id = s.id) as photo_ids
         from route_stops s join routes r on r.id = s.route_id join profiles d on d.id = r.driver_id
         left join visits v on v.route_stop_id = s.id
        where s.property_id = $1 and s.status <> 'removed' and r.status <> 'cancelled'
        order by r.service_date desc, coalesce(s.finished_at, r.planned_start) desc limit 100`,
      [id],
    );
    return { box, history };
  });
}

async function assertSiteFree(tx: Tx, siteId: string, exceptId: string | null) {
  const [taken] = await tx.query<{ id: string }>(`select id from properties where kind = 'mailbox' and upper(site_id) = upper($1) and ($2::uuid is null or id <> $2)`, [siteId, exceptId]);
  if (taken) throw new Error(`Another mailbox already uses site ID ${siteId}`);
}

export async function createMailbox(user: SessionUser, raw: unknown) {
  requireRole(user, 'admin');
  const m = mailboxInputSchema.parse(raw);
  return asUser(user, async (tx) => {
    await assertSiteFree(tx, m.siteId, null);
    const owner = await mailboxOwnerId(tx);
    const [row] = await tx.query<{ id: string }>(
      `insert into properties (client_id, kind, site_id, address, lat, lng, instructions, service_minutes, active, extra, location_source)
       values ($1, 'mailbox', $2, $3, $4, $5, $6, $7, $8, $9::text::jsonb, 'manual') returning id`,
      [owner, m.siteId, m.address, m.lat, m.lng, m.instructions, m.serviceMinutes, m.active, JSON.stringify(m.extra)],
    );
    return row.id;
  });
}

export async function updateMailbox(user: SessionUser, id: string, raw: unknown) {
  requireRole(user, 'admin');
  const m = mailboxInputSchema.parse(raw);
  const before = await asUser(user, async (tx) => {
    await assertSiteFree(tx, m.siteId, id);
    const [b] = await tx.query<{ active: boolean; extra: Record<string, string> }>(`select active, extra from properties where id = $1 and kind = 'mailbox'`, [id]);
    if (!b) throw new Error('Mailbox not found');
    await tx.query(
      `update properties set site_id = $2, address = $3, lat = $4, lng = $5, instructions = $6, service_minutes = $7, extra = $8::text::jsonb, updated_at = now()
        where id = $1`,
      [id, m.siteId, m.address, m.lat, m.lng, m.instructions, m.serviceMinutes, JSON.stringify({ ...b.extra, ...m.extra })],
    );
    return b;
  });
  // Active changes go through the shared path, so routes already planned are updated too.
  if (before.active !== m.active) await setPropertyActive(user, id, m.active);
}

export async function setMailboxActive(user: SessionUser, id: string, active: boolean) {
  return setPropertyActive(user, id, active);
}

// ---------------------------------------------------------------- import (Excel or CSV)

/** Rows of the uploaded file. Excel (.xlsx) and CSV both work. */
export function readSheet(bytes: Uint8Array): string[][] {
  if (!bytes.byteLength) throw new Error('The file is empty');
  if (isZip(bytes)) return readXlsxRows(bytes);
  // Old Excel (.xls) files start with this signature and cannot be read.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('Old Excel files (.xls) are not supported. Save the file as .xlsx or .csv and try again.');
  return parseCsv(new TextDecoder().decode(bytes));
}

export interface MailboxImportCheck extends MailboxImportPreview {
  /** What importing each valid row will do. */
  actions: Record<number, 'new' | 'update' | 'same'>;
  newCount: number;
  updateCount: number;
  sameCount: number;
  /** Active boxes in the app that are not in this file (left as they are). */
  missingFromFile: { id: string; site_id: string; address: string }[];
}

const sameNumber = (a: number, b: number) => Math.abs(Number(a) - Number(b)) < 1e-7;

async function check(user: SessionUser, table: string[][]): Promise<MailboxImportCheck> {
  const preview = previewMailboxRows(table);
  const existing = await asUser(user, (tx) =>
    tx.query<{ id: string; site_id: string; address: string; lat: number; lng: number; active: boolean; extra: Record<string, string> }>(
      `select id, site_id, address, lat, lng, active, extra from properties where kind = 'mailbox'`,
    ),
  );
  const bySite = new Map(existing.map((e) => [e.site_id.toUpperCase(), e]));
  const actions: MailboxImportCheck['actions'] = {};
  const inFile = new Set<string>();
  for (const r of preview.rows) {
    if (r.errors.length) continue;
    inFile.add(r.siteId);
    const e = bySite.get(r.siteId);
    if (!e) actions[r.line] = 'new';
    else {
      const extraSame = Object.entries(r.extra).every(([k, v]) => e.extra?.[k] === v);
      actions[r.line] = e.address === r.address && sameNumber(e.lat, r.lat!) && sameNumber(e.lng, r.lng!) && extraSame && e.active ? 'same' : 'update';
    }
  }
  const values = Object.values(actions);
  return {
    ...preview,
    actions,
    newCount: values.filter((a) => a === 'new').length,
    updateCount: values.filter((a) => a === 'update').length,
    sameCount: values.filter((a) => a === 'same').length,
    missingFromFile: existing.filter((e) => e.active && !inFile.has(e.site_id.toUpperCase())).map(({ id, site_id, address }) => ({ id, site_id, address })),
  };
}

export async function previewMailboxImport(user: SessionUser, bytes: Uint8Array) {
  requireRole(user, 'admin');
  return check(user, readSheet(bytes));
}

/**
 * Save the valid rows. Boxes are matched by site ID: new IDs are added, known IDs get the new
 * description and location (and are made active again). Boxes missing from the file are left alone.
 * Driver notes and minutes set in the app are kept.
 */
export async function importMailboxes(user: SessionUser, bytes: Uint8Array) {
  requireRole(user, 'admin');
  const c = await check(user, readSheet(bytes));
  if (c.headerErrors.length) throw new Error(c.headerErrors.join('; '));
  const reactivated: string[] = [];
  await asUser(user, async (tx) => {
    const owner = await mailboxOwnerId(tx);
    for (const r of c.rows) {
      const action = c.actions[r.line];
      if (!action || action === 'same') continue;
      const minutes = Number(r.extra.Minutes);
      const { Minutes: _m, Notes: notes, ...extra } = r.extra;
      if (action === 'new') {
        await tx.query(
          `insert into properties (client_id, kind, site_id, address, lat, lng, instructions, service_minutes, active, extra, location_source)
           values ($1, 'mailbox', $2, $3, $4, $5, $6, $7, true, $8::text::jsonb, 'import')`,
          [owner, r.siteId, r.address, r.lat, r.lng, notes ?? '', Number.isInteger(minutes) && minutes >= 1 && minutes <= 480 ? minutes : 5, JSON.stringify(extra)],
        );
      } else {
        const [row] = await tx.query<{ id: string; was_active: boolean }>(
          `update properties p set address = $2, lat = $3, lng = $4, extra = p.extra || $5::text::jsonb, active = true, location_source = 'import', updated_at = now()
             from (select id, active as was_active from properties where kind = 'mailbox' and upper(site_id) = $1) old
            where p.id = old.id returning p.id, old.was_active`,
          [r.siteId, r.address, r.lat, r.lng, JSON.stringify(extra)],
        );
        if (row && !row.was_active) reactivated.push(row.id);
      }
    }
  });
  return { created: c.newCount, updated: c.updateCount, unchanged: c.sameCount, invalid: c.rows.length - c.validCount, reactivated: reactivated.length };
}
