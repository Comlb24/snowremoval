'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import * as S from '@snow/server';
import type { MailboxRoutesInput } from '@snow/core';
import { requirePageRole } from '@/lib/session';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const msg = (e: unknown) => (e instanceof ZodError ? e.issues.map((i) => i.message).join('; ') : e instanceof Error ? e.message : String(e));
const MAX_FILE = 4 * 1024 * 1024;

export async function saveMailboxAction(f: FormData) {
  const user = await requirePageRole('admin');
  let id = str(f, 'id');
  const data = {
    siteId: str(f, 'siteId'), address: str(f, 'address'), lat: str(f, 'lat'), lng: str(f, 'lng'),
    serviceMinutes: str(f, 'serviceMinutes') || undefined, instructions: str(f, 'instructions'),
    active: id ? str(f, 'active') !== 'false' : true,
  };
  try {
    if (id) await S.updateMailbox(user, id, data);
    else id = await S.createMailbox(user, data);
  } catch (e) {
    redirect(`${id ? `/admin/mailboxes/${id}` : '/admin/mailboxes/new'}?error=${encodeURIComponent(msg(e))}`);
  }
  revalidatePath('/admin/mailboxes');
  redirect(`/admin/mailboxes/${id}?msg=Mailbox+saved`);
}

export async function setMailboxActiveAction(f: FormData) {
  const user = await requirePageRole('admin');
  const id = str(f, 'id');
  const active = str(f, 'active') === 'true';
  await S.setMailboxActive(user, id, active);
  revalidatePath('/admin/mailboxes');
  redirect(`/admin/mailboxes/${id}?msg=${active ? 'Mailbox+is+active+again' : 'Mailbox+marked+inactive'}`);
}

async function fileBytes(f: FormData) {
  const file = f.get('file');
  if (!(file instanceof File) || file.size === 0) throw new Error('Choose a file first');
  if (file.size > MAX_FILE) throw new Error('The file is larger than 4 MB');
  return new Uint8Array(await file.arrayBuffer());
}

export async function previewMailboxImportAction(f: FormData) {
  const user = await requirePageRole('admin');
  try {
    return { ok: true as const, ...(await S.previewMailboxImport(user, await fileBytes(f))) };
  } catch (e) {
    return { ok: false as const, error: msg(e) };
  }
}

export async function importMailboxesAction(f: FormData) {
  const user = await requirePageRole('admin');
  try {
    const r = await S.importMailboxes(user, await fileBytes(f));
    revalidatePath('/admin/mailboxes');
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: msg(e) };
  }
}

export async function createMailboxRoutesAction(input: MailboxRoutesInput) {
  const user = await requirePageRole('admin');
  try {
    return { ok: true as const, ...(await S.createMailboxRoutes(user, input)) };
  } catch (e) {
    return { ok: false as const, error: msg(e) };
  }
}

/** Publish every draft in a split group at once. */
export async function publishGroupAction(f: FormData) {
  const user = await requirePageRole('admin');
  const groupId = str(f, 'groupId');
  let n = 0;
  try {
    const routes = (await S.getRouteGroup(user, groupId)) ?? [];
    for (const r of routes) if (r.status === 'draft') { await S.setRouteStatus(user, r.id, 'publish'); n++; }
  } catch (e) {
    redirect(`/admin/routes/group/${groupId}?error=${encodeURIComponent(msg(e))}`);
  }
  revalidatePath(`/admin/routes/group/${groupId}`);
  redirect(`/admin/routes/group/${groupId}?msg=${encodeURIComponent(`${n} route${n === 1 ? '' : 's'} published to the drivers`)}`);
}
