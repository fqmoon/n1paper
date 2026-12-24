// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfigFromFile } from 'vite';

import {
  APP_VERSION_PLACEHOLDER,
  SDK_VERSION_PLACEHOLDER,
  readAppVersion,
  readSdkVersion,
} from './app-version.mjs';

const APP_MANIFEST = new URL('../package.json', import.meta.url);
const VITE_CONFIG = fileURLToPath(new URL('../vite.config.ts', import.meta.url));

const dist = new URL('../dist/', import.meta.url);
const files = await readdir(dist, { recursive: true });
const wasmFiles = files.filter((file) => file.endsWith('.wasm'));
if (wasmFiles.length !== 1) {
  throw new Error(`Expected one App WASM asset, found: ${wasmFiles.join(', ') || 'none'}`);
}

// The generated service worker and Workbox runtime are not App code: their
// precache manifest names every hashed asset, which would make the reference
// checks below pass even if the App bundle dropped an asset.
const javascriptFiles = files.filter((file) => {
  if (!file.endsWith('.js')) return false;
  const name = path.basename(file);
  return name !== 'sw.js' && !name.startsWith('workbox-');
});
const javascript = (await Promise.all(
  javascriptFiles.map((file) => readFile(new URL(file, dist), 'utf8')),
)).join('\n');
if (javascript.includes('data:application/wasm')) {
  throw new Error('App JavaScript contains an inline WASM data URL');
}
if (!javascript.includes(wasmFiles[0].split('/').at(-1))) {
  throw new Error(`App JavaScript does not reference ${wasmFiles[0]}`);
}

// The editor links to the document written in the reader's language, so one
// asset per language ships. Each has to be the SDK's own copy of that language,
// and each has to be reachable from the bundle.
const shaderApiFiles = files.filter((file) => /(?:^|\/)shader-api[.-][^/]+\.md$/.test(file));
if (shaderApiFiles.length !== 2) {
  throw new Error(`Expected one Shader API Markdown asset per language, found: ${shaderApiFiles.join(', ') || 'none'}`);
}
// Vite keeps the language marker and appends a hash: `shader-api.zh-<hash>.md`
// for Chinese, `shader-api-<hash>.md` for English.
const shaderApiByLanguage = new Map();
for (const file of shaderApiFiles) {
  const language = path.basename(file).startsWith('shader-api.zh') ? 'zh' : 'en';
  if (shaderApiByLanguage.has(language)) {
    throw new Error(`Expected one ${language} Shader API Markdown asset, found more than one`);
  }
  shaderApiByLanguage.set(language, file);
}
for (const [language, packagePath] of [['zh', 'n1paper/shader-api.zh.md'], ['en', 'n1paper/shader-api.md']]) {
  const asset = shaderApiByLanguage.get(language);
  if (!asset) throw new Error(`App is missing the ${language} Shader API Markdown asset`);
  const source = await readFile(new URL(import.meta.resolve(packagePath)), 'utf8');
  if (await readFile(new URL(asset, dist), 'utf8') !== source) {
    throw new Error(`App Shader API Markdown asset for ${packagePath} differs from the SDK documentation`);
  }
  if (!javascript.includes(path.basename(asset))) {
    throw new Error(`App JavaScript does not reference ${asset}`);
  }
}

// The boot overlay names the version without the bundle, so the stamp is checked
// here: a missing plugin would otherwise ship as a literal placeholder.
const html = await readFile(new URL('index.html', dist), 'utf8');
const [appVersion, sdkVersion] = await Promise.all([readAppVersion(), readSdkVersion()]);
for (const placeholder of [APP_VERSION_PLACEHOLDER, SDK_VERSION_PLACEHOLDER]) {
  if (html.includes(placeholder)) {
    throw new Error(`App index.html still carries ${placeholder}; the boot overlay would name no version`);
  }
}
const overlay = `<div class="boot-version">-1paper app@${appVersion} sdk@${sdkVersion}</div>`;
if (!html.includes(overlay)) {
  throw new Error(`App index.html does not carry ${overlay} on the boot overlay`);
}

// The dist cannot reveal which copy of the SDK it bundled, so the manifest is
// checked here: a version range would let npm resolve the dependency to the
// registry copy and the App would build against a published SDK without saying so.
const manifest = JSON.parse(await readFile(APP_MANIFEST, 'utf8'));
for (const [field, name] of [['dependencies', 'n1paper'], ['devDependencies', 'svg-stroke']]) {
  const spec = manifest[field]?.[name];
  if (typeof spec !== 'string' || !spec.startsWith('file:')) {
    throw new Error(`packages/app lists ${name} as ${JSON.stringify(spec)} in ${field}; it must be a local "file:" path`);
  }
}

// Stage 1a install metadata: the manifest must describe the App under the same
// base as the document, and every icon has to ship beside it in dist.
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, VITE_CONFIG);
const base = loaded?.config.base;
if (typeof base !== 'string' || !base.endsWith('/')) {
  throw new Error(`App base must be a path ending with "/" (got ${JSON.stringify(base)})`);
}
const manifestSource = await readFile(new URL('manifest.webmanifest', dist), 'utf8').catch(() => null);
if (manifestSource === null) {
  throw new Error('App dist is missing manifest.webmanifest');
}
const pwaManifest = JSON.parse(manifestSource);
if (pwaManifest === null || typeof pwaManifest !== 'object' || Array.isArray(pwaManifest)) {
  throw new Error('App manifest.webmanifest must contain a JSON object');
}
const expectedManifestFields = {
  name: '-1paper',
  short_name: '-1paper',
  description: 'A handwriting notebook where every layer is an editable WGSL shader. Runs in the browser on WebGPU.',
  lang: 'en',
  start_url: base,
  scope: base,
  display: 'standalone',
  theme_color: '#f7f8fa',
  background_color: '#f7f8fa',
};
for (const [field, expected] of Object.entries(expectedManifestFields)) {
  if (pwaManifest[field] !== expected) {
    throw new Error(`App manifest.webmanifest field ${field} is ${JSON.stringify(pwaManifest[field])}, expected ${JSON.stringify(expected)}`);
  }
}
const expectedIcons = [
  { src: `${base}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: `${base}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: `${base}maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
if (!Array.isArray(pwaManifest.icons)) {
  throw new Error('App manifest.webmanifest has no icons array');
}
for (const expected of expectedIcons) {
  const icon = pwaManifest.icons.find((entry) => entry?.src === expected.src);
  if (!icon) throw new Error(`App manifest.webmanifest is missing icon ${expected.src}`);
  for (const field of ['sizes', 'type', 'purpose']) {
    if (icon[field] !== expected[field]) {
      throw new Error(`App manifest.webmanifest icon ${expected.src} has ${field} ${JSON.stringify(icon[field])}, expected ${JSON.stringify(expected[field])}`);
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
const manifestLinks = [...html.matchAll(/<link\b[^>]*\brel=["']manifest["'][^>]*>/g)].map((match) => match[0]);
if (manifestLinks.length !== 1) {
  throw new Error(`App index.html must have one manifest link, found ${manifestLinks.length}`);
}
const manifestHref = /\bhref=["']([^"']+)["']/.exec(manifestLinks[0])?.[1];
if (manifestHref !== `${base}manifest.webmanifest`) {
  throw new Error(`App index.html manifest link is ${JSON.stringify(manifestHref)}, expected ${JSON.stringify(`${base}manifest.webmanifest`)}`);
}
function metaContent(name) {
  const tag = new RegExp(`<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`).exec(html)?.[0];
  return tag ? /\bcontent=["']([^"']*)["']/.exec(tag)?.[1] : undefined;
}
if (metaContent('description') !== pwaManifest.description) {
  throw new Error('App index.html description meta differs from manifest.webmanifest description');
}
if (metaContent('theme-color') !== pwaManifest.theme_color) {
  throw new Error('App index.html theme-color meta differs from manifest.webmanifest theme_color');
}
