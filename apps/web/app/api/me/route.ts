import { deleteOwnAccount } from '@snow/server';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export const GET = api(['admin', 'driver', 'client'], async (user) => ({ user }));

/** Driver or client deletes their own account from the phone app. Admins are removed on the website instead. */
export const DELETE = api(['driver', 'client'], async (user) => {
  await deleteOwnAccount(user);
  return { ok: true };
});
