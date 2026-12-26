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
import { verifyPwaArtifacts } from './pwa-artifacts.mjs';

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

// The install metadata and offline shell must describe the App under the same
// base as the document, and every file outside the generated worker pair has to
// be precached beside it.
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, VITE_CONFIG);
const base = loaded?.config.base;
await verifyPwaArtifacts({ dist: fileURLToPath(dist), base });

function serviceWorkerRegistrationSnippet(source) {
  for (const match of source.matchAll(/\.register\(/g)) {
    const start = Math.max(0, match.index - 400);
    const snippet = source.slice(start, match.index + 400);
    if (snippet.includes('sw.js') && /\bscope\b/.test(snippet)) return snippet;
  }
  return null;
}
const swRegistration = serviceWorkerRegistrationSnippet(javascript);
if (swRegistration === null) {
  throw new Error('App JavaScript does not register sw.js with a scope');
}
if (!swRegistration.includes(base)) {
  throw new Error(`App service worker registration does not use the base ${base}`);
}
