import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    browser: {
      enabled: true,
      name: 'chromium',
      provider: 'preview',
    },
    api: {
      host: '0.0.0.0',
      port: 63315
    }
  },
});
