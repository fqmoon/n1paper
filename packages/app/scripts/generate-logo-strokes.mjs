// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Writes the committed Logo stroke data from docs/logo/logo.svg.
//
//   node scripts/generate-logo-strokes.mjs          rewrite the data module
//   node scripts/generate-logo-strokes.mjs --check  fail when it is out of date
//
// `npm run dev --workspace=n1paper-app` also runs the writer whenever the
// reference document changes, so tuning the ink widths is a save away.

import { readFile, writeFile } from 'node:fs/promises';

import { readLogoStrokes, renderLogoStrokesModule } from './logo-source.mjs';

export const LOGO_STROKES_PATH = new URL('../src/logo/logo-strokes.ts', import.meta.url);

export async function currentLogoStrokesModule() {
    return renderLogoStrokesModule(await readLogoStrokes());
}

async function readExisting(path) {
    try {
        return await readFile(path, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function writeLogoStrokes() {
    const module = await currentLogoStrokesModule();
    const existing = await readExisting(LOGO_STROKES_PATH);
    await writeFile(LOGO_STROKES_PATH, module);
    return { module, changed: existing !== module };
}

/** Returns null when the committed data already matches the document. */
export async function checkLogoStrokes() {
    const module = await currentLogoStrokesModule();
    const existing = await readExisting(LOGO_STROKES_PATH);
    return existing === module ? null : module;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const check = process.argv.includes('--check');
    if (check) {
        const stale = await checkLogoStrokes();
        if (stale === null) {
            console.log('logo strokes: up to date');
        } else {
            console.error('logo strokes: src/logo/logo-strokes.ts is out of date');
            console.error('run: npm run generate:logo --workspace=n1paper-app');
            process.exitCode = 1;
        }
    } else {
        await writeLogoStrokes();
        console.log('logo strokes: wrote src/logo/logo-strokes.ts');
    }
}
