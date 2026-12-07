// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The App and the SDK carry independent versions, and the site names both.
//
// Both numbers are read as package metadata, not as runtime behaviour: the App's
// from its own manifest, the SDK's through package resolution (`n1paper` exposes
// `./package.json` for exactly this). Resolving the dependency — rather than
// walking up to `../../sdk/package.json` — is what makes the reported number the
// version of the copy that is actually installed, whatever the layout becomes.
//
// The boot overlay cannot ask either manifest at runtime — a failure page is often
// the moment the bundle never evaluated — so the build stamps both numbers into
// the static HTML instead.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** The tokens `index.html` carries until the build replaces them. */
export const APP_VERSION_PLACEHOLDER = '%N1PAPER_APP_VERSION%';
export const SDK_VERSION_PLACEHOLDER = '%N1PAPER_SDK_VERSION%';

/** Read one manifest's version, failing loudly rather than stamping an empty string. */
function manifestVersion(specifier, label) {
  const manifest = require(specifier);
  if (typeof manifest.version !== 'string' || manifest.version === '') {
    throw new Error(`${label} declares no version (got ${JSON.stringify(manifest.version)})`);
  }
  return manifest.version;
}

/** The App's own version. */
export function readAppVersion() {
  return manifestVersion('../package.json', 'packages/app/package.json');
}

/** The installed SDK's version, resolved through the package entry points. */
export function readSdkVersion() {
  return manifestVersion('n1paper/package.json', 'n1paper');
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
