// @ts-check
import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';

import node from '@astrojs/node';

import preact from '@astrojs/preact';

// https://astro.build/config
export default defineConfig({
  site: 'https://outfit.josethbalcazar.com',
  integrations: [tailwind(), preact()],
  output: 'server',
  security: {
    // Behind the Cloudflare tunnel: trust X-Forwarded-Proto only for these hosts.
    allowedDomains: [
      { hostname: 'outfit.josethbalcazar.com', protocol: 'https' },
      { hostname: 'dev-outfit.josethbalcazar.com', protocol: 'https' },
      // Local health and smoke checks.
      { hostname: '127.0.0.1' },
      { hostname: 'localhost' },
    ],
    actionBodySizeLimit: 3 * 1024 * 1024,
  },
  compressHTML: true,
  server: {
    host: '0.0.0.0'
  },
  adapter: node({
    mode: 'standalone',
  }),
});