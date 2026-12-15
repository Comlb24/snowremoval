import Link from 'next/link';
import type { ReactNode } from 'react';

/** Web version of the phone app's driver screens. Same data, same wording; needs a connection (no offline mode). */

export interface WebStop {
  id: string;
  position: number;
  status: string;
  kind: string | null;
  site_id: string | null;
  address: string;
  city: string | null;
  lat: number | null;
  lng: number | null;
  client_name: string;
  est_arrival: string | Date | null;
  window_start: string | Date | null;
  window_end: string | Date | null;
  finished_at: string | Date | null;
  instructions: string | null;
  equipment: string[] | null;
  note: string | null;
  photo_count: number;
  on_my_way_at: string | null;
}

export const isMailbox = (s: Pick<WebStop, 'kind'>) => s.kind === 'mailbox';
/** Main line for a stop: the box ID for mailboxes, the address for homes. */
export const stopTitle = (s: WebStop) => (isMailbox(s) ? `📮 ${s.site_id ?? 'Mailbox'}` : s.address);
/** Where a mailbox is, e.g. "ACROSS 101 GROSS AVE, MONCTON". */
export const mailboxWhere = (s: WebStop) => (s.city && !s.address.toUpperCase().includes(s.city.toUpperCase()) ? `${s.address}, ${s.city}` : s.address);
export const isDone = (s: Pick<WebStop, 'status'>) => s.status === 'completed' || s.status === 'blocked';

/** Large, thumb-sized buttons, like the phone app. */
const BIG = {
  primary: 'bg-sky-700 text-white active:bg-sky-800',
  secondary: 'bg-white text-slate-900 ring-1 ring-inset ring-slate-300 active:bg-slate-50',
  success: 'bg-emerald-700 text-white active:bg-emerald-800',
  warning: 'bg-white text-amber-800 ring-1 ring-inset ring-amber-400 active:bg-amber-50',
};
export const bigBtn = (v: keyof typeof BIG = 'primary') =>
  `flex w-full flex-col items-center justify-center rounded-xl px-4 py-3.5 text-lg font-bold disabled:opacity-50 ${BIG[v]}`;

export function BigSub({ children }: { children: ReactNode }) {
  return <span className="mt-0.5 text-sm font-normal opacity-80">{children}</span>;
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`mb-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</section>;
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="mb-3 inline-flex items-center gap-1 py-1 text-base font-medium text-sky-700">
      ‹ {children}
    </Link>
  );
}
