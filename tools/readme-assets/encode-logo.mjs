// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Packs the captured Logo frames into the animated WebP that the README embeds.
//
// img2webp comes from the libwebp tools (`apt install webp`). It is used instead
// of ImageMagick because ImageMagick 6's WebP delegate ignores -quality for
// animations: quality 20 and quality 90 produced byte-identical files.
//
// Usage: node tools/readme-assets/encode-logo.mjs [--quality 75] [--delay 50] [--method 4]

import { execFile } from 'node:child_process';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const framesDir = path.join(repoRoot, 'tmp/frames/logo');
const outFile = path.join(repoRoot, 'docs/assets/logo.webp');

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
};
const quality = option('quality', '75');
const delayMs = option('delay', '50');
const method = option('method', '4');

const frames = (await readdir(framesDir).catch(() => []))
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => path.join(framesDir, name));
if (frames.length === 0) {
    throw new Error(`no frames in ${path.relative(repoRoot, framesDir)}; run capture-logo.mjs first`);
}

await mkdir(path.dirname(outFile), { recursive: true });
try {
    await run('img2webp', [
        '-loop', '0',
        '-d', delayMs,
        '-lossy',
        '-q', quality,
        '-m', method,
        '-o', outFile,
        ...frames,
    ], { maxBuffer: 64 * 1024 * 1024 });
} catch (error) {
    if (error.code === 'ENOENT') throw new Error('img2webp is missing; install it with `sudo apt install webp`');
    throw error;
}

const { size } = await stat(outFile);
console.log(`${path.relative(repoRoot, outFile)}  ${frames.length} 帧 × ${delayMs}ms  q=${quality}  ${(size / 1024 / 1024).toFixed(2)}MB`);
try {
    const { stdout } = await run('webpinfo', ['-summary', outFile]);
    const line = stdout.split('\n').find((text) => text.includes('Canvas size'));
    if (line) console.log(line.trim());
} catch { /* webpinfo is optional: its absence does not affect the result */ }
