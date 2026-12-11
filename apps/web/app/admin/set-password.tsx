import { config } from '@snow/server';
import { btn, input } from '@/components/ui';
import { setAccountPasswordAction } from './actions';

/**
 * "Set new password" for a driver's or client's sign-in, folded away until opened.
 * Hidden in the development demo sign-in, which has no passwords.
 */
export function SetPassword({ accountId, back }: { accountId: string; back: string }) {
  if (config().authMode !== 'supabase') return null;
  return (
    <details className="text-sm">
      <summary className={`${btn('secondary', 'sm')} cursor-pointer list-none`}>Set new password</summary>
      <form action={setAccountPasswordAction} className="mt-2 space-y-2">
        <input type="hidden" name="accountId" value={accountId} />
        <input type="hidden" name="back" value={back} />
        <input name="password" type="text" required minLength={8} maxLength={72} autoComplete="off" spellCheck={false} placeholder="New password (8+ characters)" aria-label="New password" className={input} />
        <p className="text-xs text-slate-500">The old password stops working. Give the new one to them privately. They can sign in right away.</p>
        <button className={btn('primary', 'sm')}>Save new password</button>
      </form>
    </details>
  );
}
