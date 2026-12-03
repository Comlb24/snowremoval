import { supabasePasswordLogin, verifySession } from '@snow/server';
import { api } from '@/lib/api';
import { clientIp } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Email + password sign-in through Supabase Auth (AUTH_MODE=supabase). Returns our session token. Wrong passwords are limited. */
export const POST = api(null, async (_u, req) => {
  const { email, password } = await req.json();
  const token = await supabasePasswordLogin(String(email), String(password), await clientIp());
  return { token, user: await verifySession(token) };
});
