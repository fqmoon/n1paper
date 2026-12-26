// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const EXPECTED_MANIFEST_FIELDS = {
  name: '-1paper',
  short_name: '-1paper',
  description: 'A handwriting notebook where every layer is an editable WGSL shader. Runs in the browser on WebGPU.',
  lang: 'en',
  display: 'standalone',
  theme_color: '#f7f8fa',
  background_color: '#f7f8fa',
};

const EXPECTED_ICONS = [
  { srcBase: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { srcBase: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { srcBase: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

/** True for the generated worker and the runtime it imports, which are not precached. */
function isWorkerArtifact(file) {
  const name = path.posix.basename(file);
  return name === 'sw.js' || (name.startsWith('workbox-') && name.endsWith('.js'));
}

/**
 * Turns a URL relative to the worker scope into its path inside dist, rejecting
 * anything that would escape the configured base instead of silently accepting it.
 */
function scopedDistPath(url, base, label) {
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url)) {
    throw new Error(`${label} ${JSON.stringify(url)} is not a local asset under the base ${base}`);
  }
  let value = url.split(/[?#]/)[0];
  if (value.startsWith(base)) {
    value = value.slice(base.length);
  } else if (value.startsWith('/')) {
    throw new Error(`${label} ${JSON.stringify(url)} escapes the base ${base}`);
  }
  while (value.startsWith('./')) value = value.slice(2);
  if (!value || value.endsWith('/')) {
    throw new Error(`${label} ${JSON.stringify(url)} does not name a file under the base ${base}`);
  }
  return value;
}

/**
 * Verifies the install metadata and the generated offline shell against the
 * configured base path. Everything here is checkable from the built files
 * alone; the browser behavior that consumes them is covered elsewhere.
 */
export async function verifyPwaArtifacts({ dist, base }) {
  if (typeof base !== 'string' || !base.endsWith('/')) {
    throw new Error(`App base must be a path ending with "/" (got ${JSON.stringify(base)})`);
  }
  const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));

  const manifestSource = await readFile(path.join(dist, 'manifest.webmanifest'), 'utf8').catch(() => null);
  if (manifestSource === null) {
    throw new Error('App dist is missing manifest.webmanifest');
  }
  const pwaManifest = JSON.parse(manifestSource);
  if (pwaManifest === null || typeof pwaManifest !== 'object' || Array.isArray(pwaManifest)) {
    throw new Error('App manifest.webmanifest must contain a JSON object');
  }
  const expectedManifestFields = {
    ...EXPECTED_MANIFEST_FIELDS,
    start_url: base,
    scope: base,
  };
  for (const [field, expected] of Object.entries(expectedManifestFields)) {
    if (pwaManifest[field] !== expected) {
      throw new Error(`App manifest.webmanifest field ${field} is ${JSON.stringify(pwaManifest[field])}, expected ${JSON.stringify(expected)}`);
    }
  }
  if (!Array.isArray(pwaManifest.icons)) {
    throw new Error('App manifest.webmanifest has no icons array');
  }
  for (const expected of EXPECTED_ICONS) {
    const src = `${base}${expected.srcBase}`;
    const icon = pwaManifest.icons.find((entry) => entry?.src === src);
    if (!icon) throw new Error(`App manifest.webmanifest is missing icon ${src}`);
    for (const field of ['sizes', 'type', 'purpose']) {
      if (icon[field] !== expected[field]) {
        throw new Error(`App manifest.webmanifest icon ${src} has ${field} ${JSON.stringify(icon[field])}, expected ${JSON.stringify(expected[field])}`);
      }
    }
  }
  for (const icon of pwaManifest.icons) {
    if (typeof icon?.src !== 'string' || !icon.src.startsWith(base)) {
      throw new Error(`App manifest.webmanifest icon ${JSON.stringify(icon?.src)} is outside the base ${base}`);
    }
    const iconPath = icon.src.slice(base.length);
    if (!iconPath || !files.includes(iconPath)) {
      throw new Error(`App manifest.webmanifest icon ${icon.src} is missing from dist`);
    }
  }

  const html = await readFile(path.join(dist, 'index.html'), 'utf8').catch(() => null);
  if (html === null) throw new Error('App dist is missing index.html');
  const manifestLinks = [...html.matchAll(/<link\b[^>]*\brel=["']manifest["'][^>]*>/g)].map((match) => match[0]);
  if (manifestLinks.length !== 1) {
    throw new Error(`App index.html must have one manifest link, found ${manifestLinks.length}`);
  }
  const manifestHref = /\bhref=["']([^"']+)["']/.exec(manifestLinks[0])?.[1];
  if (manifestHref !== `${base}manifest.webmanifest`) {
    throw new Error(`App index.html manifest link is ${JSON.stringify(manifestHref)}, expected ${JSON.stringify(`${base}manifest.webmanifest`)}`);
  }
  const metaContent = (name) => {
    const tag = new RegExp(`<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`).exec(html)?.[0];
    return tag ? /\bcontent=["']([^"']*)["']/.exec(tag)?.[1] : undefined;
  };
  if (metaContent('description') !== pwaManifest.description) {
    throw new Error('App index.html description meta differs from manifest.webmanifest description');
  }
  if (metaContent('theme-color') !== pwaManifest.theme_color) {
    throw new Error('App index.html theme-color meta differs from manifest.webmanifest theme_color');
  }

  const swSource = await readFile(path.join(dist, 'sw.js'), 'utf8').catch(() => null);
  if (swSource === null) throw new Error('App dist is missing sw.js');

  const runtimeFiles = files.filter((file) => {
    const name = path.posix.basename(file);
    return name.startsWith('workbox-') && name.endsWith('.js');
  });
  if (runtimeFiles.length === 0) {
    throw new Error('App dist is missing the Workbox runtime file sw.js uses');
  }
  if (runtimeFiles.length > 1) {
    throw new Error(`App dist has extra Workbox runtime files: ${runtimeFiles.join(', ')}`);
  }
  const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const runtimeFile = runtimeFiles.find((file) => {
    const name = path.posix.basename(file);
    const stem = name.slice(0, -'.js'.length);
    return new RegExp(`["'][^"']*${escapeRegExp(stem)}(?:\\.js)?["']`).test(swSource);
  });
  if (!runtimeFile) {
    throw new Error('App sw.js does not reference its Workbox runtime');
  }

  const skipWaitingCalls = swSource.match(/\bskipWaiting\s*\(/g) ?? [];
  const waitingMessageHandler = /addEventListener\(\s*["']message["'][\s\S]{0,300}?SKIP_WAITING[\s\S]{0,300}?skipWaiting\s*\(\s*\)/.exec(swSource);
  const guardedCalls = waitingMessageHandler?.[0].match(/\bskipWaiting\s*\(/g) ?? [];
  if (skipWaitingCalls.length > guardedCalls.length) {
    throw new Error('App sw.js calls skipWaiting unconditionally; a new worker must wait for the next cold start');
  }
  if (/\bclientsClaim\s*\(/.test(swSource)) {
    throw new Error('App sw.js calls clientsClaim; a new worker must not take over open pages');
  }
  if (!/\bcleanupOutdatedCaches\s*\(/.test(swSource)) {
    throw new Error('App sw.js does not clean up outdated caches');
  }
  if (!/createHandlerBoundToURL\(\s*["']index\.html["']\s*\)/.test(swSource)) {
    throw new Error('App sw.js does not use index.html as its navigation fallback');
  }

  const precacheCall = /precacheAndRoute\(\s*\[([\s\S]*?)\]\s*(?:,|\))/.exec(swSource);
  if (!precacheCall) {
    throw new Error('App sw.js has no precache manifest');
  }
  const precachedUrls = [...precacheCall[1].matchAll(/["']?url["']?\s*:\s*["']([^"']+)["']/g)].map((match) => match[1]);
  const precached = new Set();
  for (const url of precachedUrls) {
    const file = scopedDistPath(url, base, 'App sw.js precache entry');
    if (!files.includes(file)) {
      throw new Error(`App sw.js precaches ${JSON.stringify(url)}, which is missing from dist`);
    }
    if (isWorkerArtifact(file)) {
      throw new Error(`App sw.js must not precache the worker artifact ${JSON.stringify(url)}`);
    }
    if (precached.has(file)) {
      throw new Error(`App sw.js precaches ${JSON.stringify(url)} more than once`);
    }
    precached.add(file);
  }
  const expectedPrecache = files.filter((file) => !isWorkerArtifact(file));
  const missing = expectedPrecache.filter((file) => !precached.has(file));
  if (missing.length > 0) {
    throw new Error(`App sw.js precache manifest is missing dist files: ${missing.join(', ')}`);
  }
  const extra = [...precached].filter((file) => !expectedPrecache.includes(file));
  if (extra.length > 0) {
    throw new Error(`App sw.js precache manifest names unexpected files: ${extra.join(', ')}`);
  }
}
