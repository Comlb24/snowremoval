import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** Public privacy policy. Linked from the App Store listing, the phone app sign-in screen and the web sign-in page. */
export const metadata: Metadata = { title: 'Privacy Policy · TRU Homestay Property Care' };

const CONTACT = 'hi@truhomestay.ca';
const UPDATED = 'December 2, 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="mt-2 space-y-3 text-slate-700">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const mail = (
    <a href={`mailto:${CONTACT}`} className="font-medium text-sky-700 underline">
      {CONTACT}
    </a>
  );
  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-2xl px-4 py-10 leading-relaxed">
        <p className="text-sm font-medium text-slate-500">TRU Homestay Property Care</p>
        <h1 className="mt-1 text-3xl font-bold text-slate-900">Privacy Policy</h1>
        <p className="mt-2 text-sm text-slate-500">Last updated: {UPDATED}</p>

        <p className="mt-6 text-slate-700">
          TRU Homestay Property Care (“we”, “us”) provides snow removal and property care. This policy explains what information our website (app.truhomestay.ca) and our
          TruHome Care phone app collect, why we collect it, and the choices you have. We follow Canada’s Personal Information Protection and Electronic Documents Act
          (PIPEDA).
        </p>

        <Section title="Who uses the app">
          <p>
            The app is for our clients, our drivers and our office staff. We create every account ourselves. You cannot sign up in the app, and the app has no
            advertising.
          </p>
        </Section>

        <Section title="What we collect">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Account details:</strong> name, email address and role (client, driver or staff). Passwords are stored by our sign-in provider in a protected
              form. We never see them.
            </li>
            <li>
              <strong>Client and property details:</strong> name, phone number, email address, service address, how you want to be contacted, and notes about the
              property (for example, where to pile snow).
            </li>
            <li>
              <strong>Service records:</strong> service dates and times, the status of each visit, driver notes and optional photos of the driveway after service.
            </li>
            <li>
              <strong>Messages:</strong> the texts and emails we send you about your service, and whether they were delivered.
            </li>
            <li>
              <strong>Driver work records:</strong> shift start and end times and hours worked, used to pay our drivers. When a driver views a client’s phone number,
              we record that it was viewed.
            </li>
            <li>
              <strong>Camera and photos:</strong> the phone app, or the driver&rsquo;s web browser, asks for camera or photo library access only when a driver chooses to add a
              driveway photo. We do not read any other photos on the phone.
            </li>
          </ul>
          <p>We do not track your location, and we do not collect information for advertising.</p>
        </Section>

        <Section title="How we use it">
          <ul className="list-disc space-y-2 pl-5">
            <li>To plan routes and deliver snow removal and property care.</li>
            <li>To tell you when your driver is on the way and when service is done.</li>
            <li>To keep records of the service we provided and to handle questions or complaints.</li>
            <li>To calculate driver hours and pay.</li>
            <li>To keep the app secure and working.</li>
          </ul>
          <p>We do not sell or rent your information.</p>
        </Section>

        <Section title="Who we share it with">
          <p>We share information only with service providers that help us run the app, and only what they need:</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Supabase</strong>: database, sign-in and photo storage.
            </li>
            <li>
              <strong>Vercel</strong>: website and app server hosting.
            </li>
            <li>
              <strong>Twilio</strong>: sending text messages.
            </li>
            <li>
              <strong>Google Maps Platform</strong>: address suggestions and road travel times between stops.
            </li>
            <li>
              <strong>Expo</strong>: delivering updates to the phone app.
            </li>
          </ul>
          <p>
            These providers may store or process information outside Canada, including in the United States. There it may be subject to the laws of that country. We
            may also share information if the law requires it.
          </p>
        </Section>

        <Section title="How long we keep it">
          <p>
            We keep account, property and service records while you are our client or driver, and after that only as long as we need them for business, tax or legal
            reasons. Saved road travel times are deleted after 30 days. When we no longer need information, we delete it.
          </p>
        </Section>

        <Section title="How we protect it">
          <p>
            Information is sent over encrypted connections (HTTPS). Each person can see only what their role needs: drivers see only the stops on their own routes,
            and clients see only their own properties. Photos are private and are never posted publicly.
          </p>
        </Section>

        <Section title="Your choices and rights">
          <ul className="list-disc space-y-2 pl-5">
            <li>You can ask to see the information we hold about you, or ask us to correct it.</li>
            <li>
              You can ask us to delete your account and information. Email us from the address on your account. We will confirm and delete it within 30 days, except
              records we must keep by law.
            </li>
            <li>You can ask us to stop sending you texts or emails. You can also reply STOP to any text.</li>
          </ul>
          <p>To make any of these requests, email {mail}.</p>
        </Section>

        <Section title="Children">
          <p>The app is not meant for children under 16, and we do not knowingly collect their information.</p>
        </Section>

        <Section title="Changes to this policy">
          <p>If we change this policy, we will post the new version on this page and update the date at the top.</p>
        </Section>

        <Section title="Contact us">
          <p>Questions about privacy? Email {mail}.</p>
        </Section>
      </div>
    </main>
  );
}
