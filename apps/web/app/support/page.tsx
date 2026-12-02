import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Public support page. Used as the App Store "Support URL" and linked from the web sign-in page. */
export const metadata: Metadata = { title: 'Support · TRU Homestay Property Care' };

const CONTACT = 'hi@truhomestay.ca';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="mt-2 space-y-3 text-slate-700">{children}</div>
    </section>
  );
}

export default function SupportPage() {
  const mail = (subject: string) => (
    <a href={`mailto:${CONTACT}?subject=${encodeURIComponent(subject)}`} className="font-medium text-sky-700 underline">
      {CONTACT}
    </a>
  );
  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-2xl px-4 py-10 leading-relaxed">
        <p className="text-sm font-medium text-slate-500">TRU Homestay Property Care</p>
        <h1 className="mt-1 text-3xl font-bold text-slate-900">Support</h1>
        <p className="mt-4 text-slate-700">Need help with the TruHome Care app or your snow removal service? We are happy to help.</p>

        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm font-medium text-slate-500">Email us</p>
          <a href={`mailto:${CONTACT}?subject=${encodeURIComponent('TruHome Care support')}`} className="mt-1 block text-2xl font-semibold text-sky-700 underline">
            {CONTACT}
          </a>
          <p className="mt-3 text-sm text-slate-600">Please include your name, your service address, and a short description of the problem. A screenshot helps too.</p>
        </div>

        <Section title="I cannot sign in">
          <p>
            We create every account. If you forgot your password or your account does not work, email {mail('Sign-in help')} from the address on your account. We
            will reset it for you.
          </p>
        </Section>

        <Section title="I do not have an account">
          <p>The app is for our clients and drivers. If you are a client and want access, email {mail('Account request')}.</p>
        </Section>

        <Section title="Questions about my service">
          <p>For service times, missed visits or changes to your property details, email {mail('Service question')}.</p>
        </Section>

        <Section title="Stop texts or emails">
          <p>Reply STOP to any text from us, or email {mail('Stop messages')} and we will update your preferences.</p>
        </Section>

        <Section title="Delete my account">
          <p>
            Email {mail('Delete my account')} from the address on your account. We will confirm and delete your account and information within 30 days, except
            records we must keep by law.
          </p>
        </Section>

        <Section title="Privacy">
          <p>
            Read our{' '}
            <Link href="/privacy" className="font-medium text-sky-700 underline">
              Privacy Policy
            </Link>{' '}
            to see what we collect and how we use it.
          </p>
        </Section>
      </div>
    </main>
  );
}
