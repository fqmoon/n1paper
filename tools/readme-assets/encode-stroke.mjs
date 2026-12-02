// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Packs the captured writing frames into the animated WebP the README embeds.
//
// Usage: node tools/readme-assets/encode-stroke.mjs [--quality 80] [--delay 40] [--method 4]

import { execFile } from 'node:child_process';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const framesDir = path.join(repoRoot, 'tmp/frames/stroke');
const outFile = path.join(repoRoot, 'docs/assets/stroke-writing.webp');

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
};
const quality = option('quality', '80');
const delayMs = option('delay', '40');
const method = option('method', '4');

const frames = (await readdir(framesDir).catch(() => []))
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => path.join(framesDir, name));
if (frames.length === 0) {
    throw new Error(`no frames in ${path.relative(repoRoot, framesDir)}; run capture-stroke.mjs first`);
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
