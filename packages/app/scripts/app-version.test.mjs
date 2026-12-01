// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The boot overlay names the version without the bundle, so the number is
// stamped into the static HTML at build time. These checks keep that stamp
// honest without a browser: the value it writes is the SDK's, and the document
// it writes into is the one that ships.

import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

import { readAppVersion, stampAppVersion, VERSION_PLACEHOLDER } from './app-version.mjs';

const INDEX_HTML = new URL('../index.html', import.meta.url);
const SDK_MANIFEST = new URL('../../sdk/package.json', import.meta.url);

test('stamps the version the App shows after boot', async () => {
    const manifest = JSON.parse(await readFile(SDK_MANIFEST, 'utf8'));

    // `N1Paper.version` comes from this manifest, so the failure page and the App
    // cannot disagree about which build a bug report is about.
    expect(await readAppVersion()).toBe(manifest.version);
});

test('replaces every placeholder and leaves the rest of the document alone', () => {
    const document = `<div class="boot-version">-1paper v${VERSION_PLACEHOLDER}</div><p>${VERSION_PLACEHOLDER}</p>`;

    const stamped = stampAppVersion(document, '9.9.9');

    expect(stamped).toBe('<div class="boot-version">-1paper v9.9.9</div><p>9.9.9</p>');
});

test('fails instead of shipping a document with no version', () => {
    expect(() => stampAppVersion('<div>no token here</div>', '9.9.9')).toThrow(VERSION_PLACEHOLDER);
});

test('the shipped document carries the placeholder exactly once', async () => {
    const html = await readFile(INDEX_HTML, 'utf8');

    // One element, outside the failure page: the version has to survive the
    // module-load fallback, which never reveals that page.
    expect(html.split(VERSION_PLACEHOLDER)).toHaveLength(2);
    expect(html).toContain(`<div class="boot-version">-1paper v${VERSION_PLACEHOLDER}</div>`);
});
