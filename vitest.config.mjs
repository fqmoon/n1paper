import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    browser: {
      api: {
        port: 9000,
      },
      enabled: true,
      name: 'chromium',
      provider: 'preview',
    }
  },
});
