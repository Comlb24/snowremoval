import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@snow/core', '@snow/server'],
  serverExternalPackages: ['@electric-sql/pglite', 'twilio', 'postgres'],
  poweredByHeader: false,
  // Mailbox sheets are uploaded through a server action (the page allows up to 4 MB).
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
};

export default nextConfig;
