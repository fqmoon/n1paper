// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Builds the site's own images from the Logo animation:
//
//   packages/app/public/og-image.png        1200x630, one frame of the clip on paper
//   packages/app/public/favicon.ico         16 and 32, the same frame downsampled,
//                                           on transparency
//   packages/app/public/apple-touch-icon.png 180x180, on paper (iOS fills
//                                           transparency with black)
//   packages/app/public/icon-192.png       192x192, on paper
//   packages/app/public/icon-512.png       512x512, on paper
//   packages/app/public/maskable-512.png   512x512, on paper, same 12% margin as
//                                           the plain icons (the ink reaches 43%
//                                           of the half side; common circle and
//                                           rounded masks keep it, aggressive ones
//                                           may clip a stroke tip)
//
//   node tools/readme-assets/make-site-icons.mjs [--frame 0]
//
// The clip is the source of truth: the crawler card and the tab icon are the Logo
// as it is drawn, not a redrawn approximation. Chromium does the decoding, so no
// image tooling is required — the frame is rendered into a canvas at its native
// 640x538 and screenshot at the target size.
//
// Nothing here animates. The Open Graph crawlers do not accept WebP and browsers
// paint only the first frame of an animated favicon, so a still is what both
// consumers actually get.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import pw from 'playwright';

const { chromium } = pw;

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const clipPath = path.join(repoRoot, 'docs/assets/logo.webp');
const publicDir = path.join(repoRoot, 'packages/app/public');

const args = process.argv.slice(2);
const frameIndex = (() => {
    const index = args.indexOf('--frame');
    return index === -1 ? 0 : Number(args[index + 1]);
})();

/** The paper the App draws on: the card and the touch icon are flattened onto it. */
const PAPER = '#f7f8fa';

const clip = (await readFile(clipPath)).toString('base64');

/**
 * Draws the requested frame of the clip into a canvas of the given size and
 * returns a PNG buffer. `fit` scales the ink to that box; `inset` is the share of
 * the box left empty on each side; `paper` paints a background, and leaving it
 * out keeps the ink on transparency.
 */
async function renderInk(page, { width, height, fit, inset, paper = PAPER }) {
    const target = {
        width: Math.round(fit * (1 - inset * 2)),
        height: Math.round(fit * (1 - inset * 2)),
    };
    const png = await page.evaluate(
        async ({ clip, frameIndex, width, height, target, paper }) => {
            const image = new Image();
            image.src = `data:image/webp;base64,${clip}`;
            await image.decode();

            // A decoded animated WebP exposes its frames through ImageDecoder; the
            // <img> element alone would only ever hand back the first one.
            let frame = image;
            if (frameIndex > 0 && 'ImageDecoder' in window) {
                const decoder = new ImageDecoder({ data: await (await fetch(image.src)).arrayBuffer(), type: 'image/webp' });
                await decoder.tracks.ready;
                const { image: decoded } = await decoder.decode({ frameIndex });
                frame = decoded;
            }

            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext('2d');
            if (paper) {
                context.fillStyle = paper;
                context.fillRect(0, 0, width, height);
            }
            context.imageSmoothingQuality = 'high';

            // <img> exposes naturalWidth; a decoded ImageBitmap exposes displayWidth.
            const sourceWidth = frame.naturalWidth ?? frame.displayWidth;
            const sourceHeight = frame.naturalHeight ?? frame.displayHeight;
            const scale = Math.min(target.width / sourceWidth, target.height / sourceHeight);
            const drawWidth = sourceWidth * scale;
            const drawHeight = sourceHeight * scale;
            context.drawImage(frame, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);

            const blob = await canvas.convertToBlob({ type: 'image/png' });
            return [...new Uint8Array(await blob.arrayBuffer())];
        },
        { clip, frameIndex, width, height, target, paper },
    );
    return Buffer.from(png);
}

/**
 * ICO is a header plus one directory entry per image; each entry may carry a PNG
 * verbatim, which is what every browser on this list reads.
 */
function packIco(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0); // reserved
    header.writeUInt16LE(1, 2); // type: icon
    header.writeUInt16LE(images.length, 4);

    let offset = 6 + images.length * 16;
    const entries = images.map(({ size, png }) => {
        const entry = Buffer.alloc(16);
        entry.writeUInt8(size >= 256 ? 0 : size, 0); // width, 0 means 256
        entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
        entry.writeUInt8(0, 2); // palette size
        entry.writeUInt8(0, 3); // reserved
        entry.writeUInt16LE(1, 4); // colour planes
        entry.writeUInt16LE(32, 6); // bits per pixel
        entry.writeUInt32LE(png.length, 8);
        entry.writeUInt32LE(offset, 12);
        offset += png.length;
        return entry;
    });

    return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}

const browser = await chromium.launch();
const page = await browser.newPage();

await mkdir(publicDir, { recursive: true });

// The card: the whole mark, centred on the paper the App paints.
const card = await renderInk(page, { width: 1200, height: 630, fit: 500, inset: 0 });
await writeFile(path.join(publicDir, 'og-image.png'), card);

// The tab icon: the same mark, square, with a margin so the ink does not touch
// the edge of the tab. Downsampled from the 640-wide frame, not redrawn. It keeps
// the clip's transparency -- a tab bar can be either colour, and a paper-coloured
// square would show as a tile in the dark one.
const small = await renderInk(page, { width: 32, height: 32, fit: 32, inset: 0.06, paper: null });
const tiny = await renderInk(page, { width: 16, height: 16, fit: 16, inset: 0.06, paper: null });
await writeFile(path.join(publicDir, 'favicon.ico'), packIco([
    { size: 16, png: tiny },
    { size: 32, png: small },
]));

const touch = await renderInk(page, { width: 180, height: 180, fit: 180, inset: 0.12 });
await writeFile(path.join(publicDir, 'apple-touch-icon.png'), touch);

// The app icons: the same paper-backed square as the touch icon, at the sizes
// the manifest asks for.
for (const size of [192, 512]) {
    const icon = await renderInk(page, { width: size, height: size, fit: size, inset: 0.12 });
    await writeFile(path.join(publicDir, `icon-${size}.png`), icon);
}

// The maskable icon: the system clips this one to its own shape. It keeps the
// same 12% margin as the plain icons so the mark has the same presence on a
// home screen; the measured ink reaches 43.4% of the side's half, a little past
// the 40% guaranteed safe circle, so only aggressive non-circular masks can
// clip a stroke tip.
const maskable = await renderInk(page, { width: 512, height: 512, fit: 512, inset: 0.12 });
await writeFile(path.join(publicDir, 'maskable-512.png'), maskable);

await browser.close();

console.log(
    `frame ${frameIndex}: og-image.png 1200x630, favicon.ico 16+32, ` +
        'apple-touch-icon.png 180x180, icon-192.png, icon-512.png, maskable-512.png',
);
