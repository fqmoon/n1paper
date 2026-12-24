// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { execFileSync } from 'node:child_process';

import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

import { readAppVersion, readSdkVersion, stampBootVersions } from './scripts/app-version.mjs';

const BASE = '/n1paper/';
const LOGO_GENERATOR = new URL('./scripts/generate-logo-strokes.mjs', import.meta.url);
const LOGO_SOURCE = new URL('../../docs/logo/logo.svg', import.meta.url);

/**
 * Writes both versions into the static boot overlay. The overlay exists to be
 * read when the bundle did not run at all, so it cannot wait for the bundle to
 * report them; the numbers have to be in the HTML the server already answered
 * with. Dev gets the same stamp as the build, which is why this is not a
 * build-only transform.
 */
function stampBootVersion(versions: { appVersion: string; sdkVersion: string }): Plugin {
  return {
    name: 'stamp-boot-version',
    transformIndexHtml(html) {
      return stampBootVersions(html, versions);
    },
  };
}

/**
 * Regenerates the committed Logo stroke data when the reference document
 * changes, so tuning the ink widths is a save away: the data module is
 * re-rendered and Vite reloads whatever imports it.
 */
function logoStrokesWatch(): { name: string; apply: 'serve'; configureServer(server: ViteDevServer): void } {
  return {
    name: 'logo-strokes-watch',
    apply: 'serve',
    configureServer(server) {
      server.watcher.add(LOGO_SOURCE.pathname);
      const regenerate = (file: string) => {
        if (file !== LOGO_SOURCE.pathname) return;
        try {
          execFileSync(process.execPath, [LOGO_GENERATOR.pathname], { stdio: 'inherit' });
        } catch (error) {
          server.config.logger.error(`logo strokes: ${error instanceof Error ? error.message : String(error)}`);
        }
      };
      server.watcher.on('change', regenerate);
      server.watcher.on('add', regenerate);
    },
  };
}

function configureMarkdownCharset(server: Pick<ViteDevServer, 'middlewares'>) {
  server.middlewares.use((request, response, next) => {
    if (request.url?.split('?')[0].endsWith('.md')) {
      response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    }
    next();
  });
}

export default defineConfig(async () => {
  // Read once: the same two numbers feed `define` (the bundle) and the stamp
  // (the static overlay), so every surface of one build names one pair of values.
  const versions = { appVersion: await readAppVersion(), sdkVersion: await readSdkVersion() };

  return {
  // The published site is a GitHub Pages project page, so every asset URL needs the
  // repository prefix. Dev uses the same base: the app then takes the same path
  // locally as it will in production, and a missing prefix shows up here first.
  base: BASE,
  define: {
    __N1PAPER_APP_VERSION__: JSON.stringify(versions.appVersion),
    __N1PAPER_SDK_VERSION__: JSON.stringify(versions.sdkVersion),
  },
  plugins: [react(), logoStrokesWatch(), stampBootVersion(versions), VitePWA({
    // The App registers the generated worker itself, production builds only: the
    // plugin's injected script would also run in dev and browser tests.
    injectRegister: false,
    // A new version waits until every old page is gone and the App is opened
    // again; it never takes over a running page or reloads it.
    registerType: 'prompt',
    // No service worker in dev, HMR or the Vitest browser session.
    devOptions: { enabled: false },
    manifest: {
      name: '-1paper',
      short_name: '-1paper',
      description: 'A handwriting notebook where every layer is an editable WGSL shader. Runs in the browser on WebGPU.',
      lang: 'en',
      start_url: BASE,
      scope: BASE,
      display: 'standalone',
      theme_color: '#f7f8fa',
      background_color: '#f7f8fa',
      icons: [
        { src: `${BASE}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${BASE}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: `${BASE}maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      // Everything the App shell needs offline, not only the JS and CSS: the
      // runtime wasm, the fonts and the Shader API Markdown are fetch-time
      // assets whose absence would only show up as a stuck start.
      globPatterns: ['**/*.{html,js,css,wasm,md,woff2,woff,ttf,png,ico,svg}'],
      navigateFallback: 'index.html',
      cleanupOutdatedCaches: true,
      skipWaiting: false,
      clientsClaim: false,
    },
  }), {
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
};
});
