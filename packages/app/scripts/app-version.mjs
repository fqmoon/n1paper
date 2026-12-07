// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The App and the SDK carry independent versions, and the site names both.
//
// The version the App states about itself is `packages/app/package.json`; the one
// it states about the SDK is `packages/sdk/package.json` (the same manifest the
// SDK bakes into JavaScript and WASM, so the pair identifies which pair of builds
// a report is about). Nothing requires the two numbers to agree: the App may ship
// against an older SDK, and the SDK may move on its own.
//
// The boot overlay cannot ask either manifest at runtime — a failure page is often
// the moment the bundle never evaluated — so the build stamps both numbers into
// the static HTML instead.

import { readFile } from 'node:fs/promises';

const APP_MANIFEST = new URL('../package.json', import.meta.url);
const SDK_MANIFEST = new URL('../../sdk/package.json', import.meta.url);

/** The tokens `index.html` carries until the build replaces them. */
export const APP_VERSION_PLACEHOLDER = '%N1PAPER_APP_VERSION%';
export const SDK_VERSION_PLACEHOLDER = '%N1PAPER_SDK_VERSION%';

/** Read one manifest version, failing loudly rather than stamping an empty string. */
async function readManifestVersion(manifest, label) {
  const parsed = JSON.parse(await readFile(manifest, 'utf8'));
  if (typeof parsed.version !== 'string' || parsed.version === '') {
    throw new Error(`${label} declares no version (got ${JSON.stringify(parsed.version)})`);
  }
  return parsed.version;
}

/** Read the App's own version. */
export function readAppVersion() {
  return readManifestVersion(APP_MANIFEST, 'packages/app/package.json');
}

/** Read the version of the SDK this App is built against. */
export function readSdkVersion() {
  return readManifestVersion(SDK_MANIFEST, 'packages/sdk/package.json');
}

/**
 * Replace both placeholders in a document. A document missing one would ship a
 * boot overlay that names half a pair, so that is an error rather than a no-op.
 */
export function stampBootVersions(html, { appVersion, sdkVersion }) {
  const stamps = [
    [APP_VERSION_PLACEHOLDER, appVersion],
    [SDK_VERSION_PLACEHOLDER, sdkVersion],
  ];
  for (const [placeholder] of stamps) {
    if (!html.includes(placeholder)) {
      throw new Error(`index.html no longer carries ${placeholder}; the boot overlay would name no version`);
    }
  }
  return stamps.reduce((stamped, [placeholder, version]) => stamped.replaceAll(placeholder, version), html);
}
