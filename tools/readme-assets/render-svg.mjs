// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Rasterize a focusboard SVG to a PNG cropped to its own content.
//
//   node render-svg.mjs <in.svg> <out.png> [--width 1600] [--pad 100]
//
// `--width` is the pixel width of the *cropped* result, so the output size does
// not depend on how much empty page the board happened to have. `--pad` is in
// board units (focusboard: 100 units = one grid cell) and is kept around the
// content on all four sides.
//
// The SVG is scaled as vectors inside the browser, so text is rendered at the
// output size instead of being resampled from a larger raster.

import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const scriptArgs = process.argv.slice(2);
const [input, output] = scriptArgs.filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const flag = (name, fallback) => {
    const i = scriptArgs.indexOf(`--${name}`);
    return i === -1 ? fallback : Number(scriptArgs[i + 1]);
};
if (!input || !output) {
    console.error('usage: render-svg.mjs <in.svg> <out.png> [--width 1600] [--pad 100]');
    process.exit(2);
}

const targetWidth = flag('width', 1600);
const pad = flag('pad', 100);

const source = readFileSync(input, 'utf8');
const [, boardWidth, boardHeight] = source
    .match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)
    .map(Number);

// The board paints its own page background; the crop has to sit on the same
// color or the padding shows a seam. Read it instead of hardcoding a theme.
const background = source.match(/<rect width="100%" height="100%" fill="([^"]+)"/)?.[1] ?? '#ffffff';

const browser = await chromium.launch();
const page = await browser.newPage();

// Measure the content first: the page-sized background rect is not content, and
// borderless text blocks are, so it is every child that is not that rect.
const content = () => {
    const svg = document.querySelector('svg');
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const element of svg.children) {
        if (element.tagName === 'rect' && !element.dataset.id) continue;
        const box = element.getBBox();
        if (!box.width && !box.height) continue;
        x0 = Math.min(x0, box.x);
        y0 = Math.min(y0, box.y);
        x1 = Math.max(x1, box.x + box.width);
        y1 = Math.max(y1, box.y + box.height);
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

await page.setContent(`<body style="margin:0;background:${background}">${source}</body>`);
const box = await page.evaluate(content);

const crop = {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad),
    width: Math.min(boardWidth, box.width + pad * 2),
    height: Math.min(boardHeight, box.height + pad * 2),
};
const scale = targetWidth / crop.width;

const scaled = source.replace(
    /width="[\d.]+" height="[\d.]+"/,
    `width="${boardWidth * scale}" height="${boardHeight * scale}"`,
);
await page.setViewportSize({
    width: Math.ceil(boardWidth * scale),
    height: Math.ceil(boardHeight * scale),
});
await page.setContent(`<body style="margin:0;background:${background}">${scaled}</body>`);

const png = await page.screenshot({
    clip: {
        x: crop.x * scale,
        y: crop.y * scale,
        width: crop.width * scale,
        height: crop.height * scale,
    },
});
writeFileSync(output, png);
await browser.close();

console.log(`${output}  ${crop.width * scale}×${crop.height * scale}`);
