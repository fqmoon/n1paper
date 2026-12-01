// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The one number every surface of the site calls its version.
//
// The App prints `N1Paper.version` in the corner after boot, and the SDK refuses
// to start when that number disagrees with the WASM build, so the SDK manifest is
// the value to quote. The boot overlay cannot ask the SDK — a failure page is
// often the moment the bundle never evaluated — so the build stamps the same
// value into the static HTML instead.

import { readFile } from 'node:fs/promises';

const SDK_MANIFEST = new URL('../../sdk/package.json', import.meta.url);

/** The token `index.html` carries until the build replaces it. */
export const VERSION_PLACEHOLDER = '%N1PAPER_VERSION%';

/** Read the SDK version, failing loudly rather than stamping an empty string. */
export async function readAppVersion() {
  const manifest = JSON.parse(await readFile(SDK_MANIFEST, 'utf8'));
  if (typeof manifest.version !== 'string' || manifest.version === '') {
    throw new Error(`packages/sdk/package.json declares no version (got ${JSON.stringify(manifest.version)})`);
  }
  return manifest.version;
}

/**
 * Replace the placeholder in a document. A document without it would ship a boot
 * overlay that names no version, so that is an error rather than a no-op.
 */
export function stampAppVersion(html, version) {
  if (!html.includes(VERSION_PLACEHOLDER)) {
    throw new Error(`index.html no longer carries ${VERSION_PLACEHOLDER}; the boot overlay would name no version`);
  }
  return html.replaceAll(VERSION_PLACEHOLDER, version);
}
