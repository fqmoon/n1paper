// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile, readdir } from 'node:fs/promises';

import {
  APP_VERSION_PLACEHOLDER,
  SDK_VERSION_PLACEHOLDER,
  readAppVersion,
  readSdkVersion,
} from './app-version.mjs';

const APP_MANIFEST = new URL('../package.json', import.meta.url);

const dist = new URL('../dist/', import.meta.url);
const files = await readdir(dist, { recursive: true });
const wasmFiles = files.filter((file) => file.endsWith('.wasm'));
if (wasmFiles.length !== 1) {
  throw new Error(`Expected one App WASM asset, found: ${wasmFiles.join(', ') || 'none'}`);
}

const javascriptFiles = files.filter((file) => file.endsWith('.js'));
const javascript = (await Promise.all(
  javascriptFiles.map((file) => readFile(new URL(file, dist), 'utf8')),
)).join('\n');
if (javascript.includes('data:application/wasm')) {
  throw new Error('App JavaScript contains an inline WASM data URL');
}
if (!javascript.includes(wasmFiles[0].split('/').at(-1))) {
  throw new Error(`App JavaScript does not reference ${wasmFiles[0]}`);
}

const shaderApiFiles = files.filter((file) => /(?:^|\/)shader-api[.-][^/]+\.md$/.test(file));
if (shaderApiFiles.length !== 1) {
  throw new Error(`Expected one Shader API Markdown asset, found: ${shaderApiFiles.join(', ') || 'none'}`);
}
const shaderApiFile = shaderApiFiles[0];
const shaderApiSource = await readFile(new URL(import.meta.resolve('n1paper/shader-api.zh.md')), 'utf8');
if (await readFile(new URL(shaderApiFile, dist), 'utf8') !== shaderApiSource) {
  throw new Error('App Shader API Markdown asset differs from the SDK documentation');
}
if (!javascript.includes(shaderApiFile.split('/').at(-1))) {
  throw new Error(`App JavaScript does not reference ${shaderApiFile}`);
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
