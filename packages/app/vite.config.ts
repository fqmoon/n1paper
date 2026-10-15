// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';

function configureMarkdownCharset(server: Pick<ViteDevServer, 'middlewares'>) {
  server.middlewares.use((request, response, next) => {
    if (request.url?.split('?')[0].endsWith('.md')) {
      response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    }
    next();
  });
}

export default defineConfig({
  plugins: [react(), {
    name: 'markdown-charset',
    configureServer: configureMarkdownCharset,
    configurePreviewServer: configureMarkdownCharset,
  }],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    port: 8080,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
});
