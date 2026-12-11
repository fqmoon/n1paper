// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The rule for links that leave the App: a text link ends with the external-link
// mark, an icon-only entry never gets one. The two dynamic surfaces assert it in
// their own browser tests (the App menu entry and the release notes footer link);
// this file covers the third surface, which is the static page that exists before
// the bundle and therefore cannot be reached from a component test.
//
// The criterion is the one written in components/README.md: does the entry have
// visible text? Text → mark. Icon with only an accessible name → no mark.

import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

const INDEX_HTML = new URL('../index.html', import.meta.url);
const MARK_STYLES = new URL('../src/components/external-link/ExternalLinkMark.module.css', import.meta.url);

const ANCHOR = /<a\b[^>]*href="https?:\/\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
const MARK = /<svg class="boot-failure-external"/;
/** A slot the bundle fills from the message tables; the entry is a text link whose
    word is not in the static page, because that page speaks two languages. */
const LABEL = /data-link-label/;

/** Every outbound anchor in the document, with the text a reader would see. */
function outboundAnchors(document) {
    return [...document.matchAll(ANCHOR)].map(([tag, inner]) => ({
        tag,
        inner,
        text: inner.replace(/<[^>]*>/g, '').trim(),
        hasLabel: LABEL.test(inner),
        hasMark: MARK.test(inner),
    }));
}

/** Whether the entry reads as a link with words, now or once the bundle runs. */
function readsAsText(anchor) {
    return Boolean(anchor.text) || anchor.hasLabel;
}

test('a text link that leaves the App ends with the external-link mark', async () => {
    const anchors = outboundAnchors(await readFile(INDEX_HTML, 'utf8'));
    expect(anchors.length).toBeGreaterThan(0);

    for (const anchor of anchors) {
        if (!readsAsText(anchor)) continue;
        expect(anchor.hasMark, `${anchor.tag.slice(0, 60)}… has text but no mark`).toBe(true);
    }
});

test('an entry without visible text never carries the mark', async () => {
    // Only the icon-only case would be wrong here: the mark repeats what the icon
    // already says. The page currently has no such link, and this assertion is what
    // would notice one arriving with a mark copied from a text link.
    const anchors = outboundAnchors(await readFile(INDEX_HTML, 'utf8'));

    for (const anchor of anchors) {
        if (readsAsText(anchor)) continue;
        expect(anchor.hasMark, `${anchor.tag.slice(0, 60)}… has no text, so it must not carry the mark`).toBe(false);
    }
});

test('the static page repeats the component mark geometry instead of inventing its own', async () => {
    const styles = await readFile(MARK_STYLES, 'utf8');
    const document = await readFile(INDEX_HTML, 'utf8');
    const size = styles.match(/width:\s*([\d.]+)em/)?.[1];
    expect(size).toBeDefined();

    // The page is stamped before the bundle exists, so it cannot reference the
    // component; it repeats the numbers. Repeating them silently is how the two
    // drift, so the copy is pinned to the component's own declaration.
    const rule = document.match(/\.boot-failure-external\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain(`width: ${size}em`);
    expect(rule).toContain(`height: ${size}em`);
});
