// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The boot overlay names the App and SDK versions without the bundle, so both
// numbers are stamped into the static HTML at build time. These checks keep the
// stamp honest without a browser: each value comes from its own manifest, and
// the document it writes into is the one that ships.

import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

import {
    APP_VERSION_PLACEHOLDER,
    SDK_VERSION_PLACEHOLDER,
    readAppVersion,
    readSdkVersion,
    stampBootVersions,
} from './app-version.mjs';

const INDEX_HTML = new URL('../index.html', import.meta.url);
const APP_MANIFEST = new URL('../package.json', import.meta.url);
const SDK_MANIFEST = new URL('../../sdk/package.json', import.meta.url);

test('reads each version from its own manifest', async () => {
    const appManifest = JSON.parse(await readFile(APP_MANIFEST, 'utf8'));
    const sdkManifest = JSON.parse(await readFile(SDK_MANIFEST, 'utf8'));

    // The App states its own version, and the SDK's separately. They are not
    // required to match, so neither value may be taken from the other manifest.
    expect(await readAppVersion()).toBe(appManifest.version);
    expect(await readSdkVersion()).toBe(sdkManifest.version);
});

test('replaces every placeholder and leaves the rest of the document alone', () => {
    const document = `<div class="boot-version">-1paper app@${APP_VERSION_PLACEHOLDER} sdk@${SDK_VERSION_PLACEHOLDER}</div>`
        + `<p>${SDK_VERSION_PLACEHOLDER}</p>`;

    const stamped = stampBootVersions(document, { appVersion: '9.9.9', sdkVersion: '8.8.8' });

    expect(stamped).toBe('<div class="boot-version">-1paper app@9.9.9 sdk@8.8.8</div><p>8.8.8</p>');
});

test('fails instead of shipping a document with half a pair', () => {
    expect(() => stampBootVersions('<div>no token here</div>', { appVersion: '9.9.9', sdkVersion: '8.8.8' }))
        .toThrow(APP_VERSION_PLACEHOLDER);
    expect(() => stampBootVersions(`<p>${APP_VERSION_PLACEHOLDER}</p>`, { appVersion: '9.9.9', sdkVersion: '8.8.8' }))
        .toThrow(SDK_VERSION_PLACEHOLDER);
});

test('the shipped document carries each placeholder exactly once', async () => {
    const html = await readFile(INDEX_HTML, 'utf8');

    // One element, outside the failure page: the versions have to survive the
    // module-load fallback, which never reveals that page.
    for (const placeholder of [APP_VERSION_PLACEHOLDER, SDK_VERSION_PLACEHOLDER]) {
        expect(html.split(placeholder)).toHaveLength(2);
    }
    expect(html).toContain(
        `<div class="boot-version">-1paper app@${APP_VERSION_PLACEHOLDER} sdk@${SDK_VERSION_PLACEHOLDER}</div>`,
    );
});
