// @ts-check
import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';

// https://astro.build/config
export default defineConfig({
  output: 'server',
  // Railway terminates HTTPS, so the app sees http while the browser sends https.
  // The host check in middleware still blocks form posts from other sites.
  security: {
    checkOrigin: false,
  },
  adapter: node({
    mode: 'standalone',
  }),
  env: {
    schema: {
      TMDB_READ_ACCESS_TOKEN: envField.string({
        context: 'server',
        access: 'secret',
      }),
    },
  },
});
