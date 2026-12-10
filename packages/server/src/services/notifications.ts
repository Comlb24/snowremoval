import { localDate, addMinutes, manualEmailSubject, manualMessageSchema, NOTIFYING_ROUTE_STATUSES, onMyWayMessage, type ManualMessageInput } from '@snow/core';
import { z } from 'zod';
import { asSystem, asUser, type SessionUser } from '../db';
import { config } from '../env';
import { getMessenger } from '../adapters/messaging';
import { requireRole } from '../auth';
import { log } from '../log';
import { contactFor, recomputeRoute, recipientsOf, FIRST_RESIDENT_JOIN, RECIPIENT_COLUMNS } from './schedule';
import { purgeOldTravelTimes } from './travel';

const MAX_ATTEMPTS = 3;
const STALE_SENDING_MINUTES = 10;

/**
 * One scheduler pass. Called every minute by the backend (cron route or local runner),
 * so it keeps working when every app is closed.
 *  1. Recalculate routes that are live today (follows delays and progress).
 *  2. Send notifications that are due, each exactly once.
 */
export async function runSchedulerTick(now = new Date()) {
  const c = config();
  const today = localDate(now, c.timeZone);
  const routes = await asSystem((tx) =>
    tx.query<{ id: string }>(
      `select id from routes
        where (status in ('published', 'in_progress') and service_date between ($1::date - 1) and ($1::date + 1))
           or (status in ('paused', 'cancelled', 'completed', 'draft') and exists (
                select 1 from notifications n where n.route_id = routes.id and n.status = 'scheduled'))`,
      [today],
    ),
  );
  let created = 0;
  let cancelled = 0;
  for (const r of routes) {
    const res = await asSystem((tx) => recomputeRoute(tx, r.id, now));
    created += res.created;
    cancelled += res.cancelled;
  }
  const sent = await sendDueNotifications(now);
  // Road times may be kept for 30 days only.
  await purgeOldTravelTimes().catch((e) => log.warn(`Could not delete old road times: ${e?.message ?? e}`));
  return { routes: routes.length, created, cancelled, ...sent };
}

export async function sendDueNotifications(now = new Date()) {
  // A row stuck in 'sending' means a worker died mid-send. We cannot know if the provider got it,
  // so mark it failed for the admin instead of risking a duplicate message.
  await asSystem((tx) =>
    tx.query(
      `update notifications set status = 'failed', failed_at = now(), error = 'Interrupted while sending; not retried to avoid a duplicate', updated_at = now()
        where status = 'sending' and updated_at < $1`,
      [addMinutes(now, -STALE_SENDING_MINUTES).toISOString()],
    ),
  );

  // Claim due rows atomically. SKIP LOCKED lets several workers run without sending twice.
  const claimed = await asSystem((tx) =>
    tx.query<any>(
      `update notifications n set status = 'sending', attempts = attempts + 1, updated_at = now()
        where n.id in (select id from notifications where status = 'scheduled' and scheduled_at <= $1
                        order by scheduled_at limit 50 for update skip locked)
        returning n.*`,
      [now.toISOString()],
    ),
  );

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const n of claimed) {
    // Last check right before sending: the world may have changed since the row was scheduled.
    if (n.kind !== 'manual' && !config().autoMessages) {
      await asSystem((tx) => tx.query(`update notifications set status = 'cancelled', cancel_reason = 'Automatic messages are turned off', updated_at = now() where id = $1`, [n.id]));
      skipped++;
      continue;
    }
    if (n.kind !== 'manual') {
      const [ok] = await asSystem((tx) =>
        tx.query<{ ok: boolean }>(
          `select (r.status = any($2::text::text[]) and s.status = 'pending' and not c.opted_out and not c.internal and p.active) as ok
             from route_stops s join routes r on r.id = s.route_id join properties p on p.id = s.property_id join clients c on c.id = p.client_id
            where s.id = $1`,
          [n.route_stop_id, `{${NOTIFYING_ROUTE_STATUSES.join(',')}}`],
        ),
      );
      if (!ok?.ok) {
        await asSystem((tx) => tx.query(`update notifications set status = 'cancelled', cancel_reason = 'No longer relevant at send time', updated_at = now() where id = $1`, [n.id]));
        skipped++;
        continue;
      }
    } else {
      const [c] = await asSystem((tx) => tx.query<{ opted_out: boolean; internal: boolean }>('select opted_out, internal from clients where id = $1', [n.client_id]));
      if (c?.opted_out || c?.internal) {
        await asSystem((tx) => tx.query(`update notifications set status = 'cancelled', cancel_reason = 'Client opted out', updated_at = now() where id = $1`, [n.id]));
        skipped++;
        continue;
      }
    }

    const messenger = getMessenger(n.channel);
    const res = await messenger.send({ channel: n.channel, to: n.to_address, body: n.body, subject: n.subject, notificationId: n.id });
    if (res.ok) {
      await asSystem((tx) =>
        tx.query(
          `update notifications set status = 'sent', sent_at = $2, provider_ref = $3, simulated = $4, provider = $5, error = null, updated_at = now() where id = $1`,
          [n.id, now.toISOString(), res.providerRef, res.simulated, messenger.name],
        ),
      );
      sent++;
    } else if (res.retryable && n.attempts < MAX_ATTEMPTS) {
      await asSystem((tx) =>
        tx.query(`update notifications set status = 'scheduled', scheduled_at = $2, error = $3, updated_at = now() where id = $1`, [n.id, addMinutes(now, 5).toISOString(), res.error]),
      );
    } else {
      await asSystem((tx) =>
        tx.query(`update notifications set status = 'failed', failed_at = $2, error = $3, simulated = $4, provider = $5, updated_at = now() where id = $1`, [
          n.id, now.toISOString(), res.error, res.simulated, messenger.name,
        ]),
      );
      log.warn(`Notification ${n.id} failed: ${res.error}`);
      failed++;
    }
  }
  return { claimed: claimed.length, sent, failed, skipped };
}

/** Twilio delivery status callback (SMS MessageStatus or call CallStatus). */
export async function applyProviderStatus(providerRef: string, status: string, errorCode?: string) {
  const delivered = ['delivered', 'completed', 'read'];
  const failed = ['failed', 'undelivered', 'busy', 'no-answer', 'canceled'];
  if (delivered.includes(status)) {
    await asSystem((tx) => tx.query(`update notifications set status = 'delivered', delivered_at = now(), updated_at = now() where provider_ref = $1 and status in ('sent', 'sending')`, [providerRef]));
  } else if (failed.includes(status)) {
    await asSystem((tx) =>
      tx.query(`update notifications set status = 'failed', failed_at = now(), error = $2, updated_at = now() where provider_ref = $1 and status in ('sent', 'sending', 'delivered')`, [
        providerRef, `Provider reported ${status}${errorCode ? ` (code ${errorCode})` : ''}`,
      ]),
    );
  }
}

/** Admin: send an immediate service message to one client or every client on a route. */
export async function sendManualMessage(user: SessionUser, raw: ManualMessageInput) {
  requireRole(user, 'admin');
  const input = manualMessageSchema.parse(raw);
  const targets = await asUser(user, (tx) =>
    input.target.type === 'client'
      ? tx.query<any>(
          `select c.id as client_id, c.notify_channel, c.opted_out, c.internal, cc.phone, cc.email, null::uuid as route_id, null::uuid as property_id, null::uuid as stop_id
             from clients c left join client_contacts cc on cc.client_id = c.id where c.id = $1`,
          [input.target.clientId],
        )
      : tx.query<any>(
          // Route messages are about the property, so they go to the resident when there is one.
          `select c.id as client_id, c.opted_out, c.internal, ${RECIPIENT_COLUMNS}, s.route_id, s.property_id, s.id as stop_id
             from route_stops s join properties p on p.id = s.property_id join clients c on c.id = p.client_id
             left join client_contacts cc on cc.client_id = c.id ${FIRST_RESIDENT_JOIN}
            where s.route_id = $1 and s.status <> 'removed'`,
          [input.target.routeId],
        ),
  );
  if (!targets.length) throw new Error('No recipients found');
  let queued = 0;
  const skipped: string[] = [];
  await asUser(user, async (tx) => {
    for (const t of targets) {
      // A property with several residents: every resident gets the message, each by their own method.
      for (const r of recipientsOf({ recipients: t.recipients, notify_channel: t.notify_channel, phone: t.phone, email: t.email, recipient_name: t.recipient_name ?? '' })) {
        if (t.opted_out || t.internal || !r.to) {
          skipped.push(t.client_id);
          continue;
        }
        const messenger = getMessenger(r.channel);
        await tx.query(
          `insert into notifications (client_id, property_id, route_id, route_stop_id, kind, channel, to_address, body, subject, scheduled_at, status, simulated, provider, created_by)
           values ($1, $2, $3, $4, 'manual', $5, $6, $7, $8, now(), 'scheduled', $9, $10, $11)`,
          [t.client_id, t.property_id, t.route_id, t.stop_id, r.channel, r.to, input.body, r.channel === 'email' ? manualEmailSubject(config().businessName) : null, messenger.simulated, messenger.name, user.id],
        );
        queued++;
      }
    }
  });
  const result = await sendDueNotifications(new Date());
  return { queued, skippedOptedOut: skipped.length, ...result };
}

/** Dedupe key for one recipient's "On my way" message: one per stop and address, so a double tap never texts twice. */
export const onMyWayKey = (stopId: string, to: string) => `on_my_way:${stopId}:${to}`;

export type OnMyWayResult =
  | { result: 'sent' | 'already_sent'; at: string }
  | { result: 'failed'; error: string }
  | { result: 'opted_out' | 'no_contact' | 'not_applicable' };

/** Driver: tell the client (or every resident of the property) that the driver is on the way. Sent at once, once per stop. */
export async function sendOnMyWay(user: SessionUser, rawStopId: string): Promise<OnMyWayResult> {
  requireRole(user, 'driver');
  const stopId = z.uuid().parse(rawStopId);
  // Permission check: raises unless the stop is on this driver's active route.
  const [stop] = await asUser(user, (tx) => tx.query<{ status: string }>('select status from app.assert_driver_stop($1)', [stopId]));
  if (['completed', 'blocked', 'removed'].includes(stop.status)) throw new Error('This stop is already finished');

  // Everything already sent (or tried) for this stop, from any recipient. Older rows used one key per stop.
  const existing = async () =>
    asSystem((tx) =>
      tx.query<{ status: string; at: Date; error: string | null }>(
        `select status, coalesce(sent_at, created_at) as at, error from notifications
          where (dedupe_key = $1 or dedupe_key like $2) and status <> 'cancelled' order by created_at desc`,
        [`on_my_way:${stopId}`, `on_my_way:${stopId}:%`],
      ),
    );
  const prev = await existing();
  if (prev.length) return { result: 'already_sent', at: new Date(prev[0].at).toISOString() };

  const [t] = await asSystem((tx) =>
    tx.query<any>(
      `select c.id as client_id, c.opted_out, c.internal, p.address, s.route_id, s.property_id, ${RECIPIENT_COLUMNS}
         from route_stops s join properties p on p.id = s.property_id join clients c on c.id = p.client_id
         left join client_contacts cc on cc.client_id = c.id ${FIRST_RESIDENT_JOIN}
        where s.id = $1`,
      [stopId],
    ),
  );
  // Mailboxes (internal owner): there is nobody to tell.
  if (t.internal) return { result: 'not_applicable' };
  if (t.opted_out) return { result: 'opted_out' };
  const recipients = recipientsOf(t).filter((r) => r.to);
  if (!recipients.length) return { result: 'no_contact' };

  let inserted = 0;
  for (const r of recipients) {
    const msg = onMyWayMessage({ name: r.name, address: t.address, businessName: config().businessName }, r.channel);
    const messenger = getMessenger(r.channel);
    const rows = await asSystem((tx) =>
      tx.query<{ id: string }>(
        `insert into notifications (client_id, property_id, route_id, route_stop_id, kind, channel, to_address, body, subject, scheduled_at, status, simulated, provider, dedupe_key, created_by)
         values ($1, $2, $3, $4, 'manual', $5, $6, $7, $8, now(), 'scheduled', $9, $10, $11, $12)
         on conflict (dedupe_key) where dedupe_key is not null and status <> 'cancelled' do nothing
         returning id`,
        [t.client_id, t.property_id, t.route_id, stopId, r.channel, r.to, msg.body, msg.subject, messenger.simulated, messenger.name, onMyWayKey(stopId, r.to!), user.id],
      ),
    );
    inserted += rows.length;
  }
  if (inserted) await sendDueNotifications(new Date());
  const now = await existing();
  if (!now.length) return { result: 'failed', error: 'The message was not sent' };
  if (!inserted) return { result: 'already_sent', at: new Date(now[0].at).toISOString() };
  // It counts as failed only when nobody got it.
  if (now.every((n) => n.status === 'failed')) return { result: 'failed', error: now[0].error ?? 'The message could not be sent' };
  return { result: 'sent', at: new Date(now[0].at).toISOString() };
}

export interface CommunicationFilter {
  status?: string;
  routeId?: string;
  clientId?: string;
  limit?: number;
}

/** Admin communications history. Phone numbers are included only for admins (RLS). */
export async function listCommunications(user: SessionUser, f: CommunicationFilter = {}) {
  requireRole(user, 'admin');
  return asUser(user, (tx) =>
    tx.query<any>(
      `select n.id, n.kind, n.channel, n.subject, n.status, n.simulated, n.provider, n.provider_ref, n.body, n.window_start, n.window_end,
              n.scheduled_at, n.sent_at, n.delivered_at, n.failed_at, n.error, n.cancel_reason, n.created_at, n.to_address, n.dedupe_key,
              c.id as client_id, c.name as client_name, p.address, n.route_id, r.service_date::text as service_date
         from notifications n join clients c on c.id = n.client_id
         left join properties p on p.id = n.property_id left join routes r on r.id = n.route_id
        where ($1::text is null or n.status = $1) and ($2::uuid is null or n.route_id = $2) and ($3::uuid is null or n.client_id = $3)
        order by coalesce(n.sent_at, n.scheduled_at) desc limit $4`,
      [f.status ?? null, f.routeId ?? null, f.clientId ?? null, f.limit ?? 200],
    ),
  );
}
