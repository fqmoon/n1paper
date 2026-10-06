// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
// Use the built public SDK and real WASM; source tests otherwise mock the core.
import { N1Paper } from '../dist/n1paper.js';
import wasmUrl from '../dist/n1paper-core.wasm?url';

const RED = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.25, 0.0, 0.0, 0.5); }';
const BLUE = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0, 0.0, 1.0, 1.0); }';
const GREEN_OVER = '@fragment fn n1_fragment_main(@builtin(position) p: vec4f) -> @location(0) vec4f { return vec4f(0.0, 0.25, 0.0, 0.5) + n1_previous_color(p.xy) * 0.5; }';
let paper;
let canvas;
const bitmaps = [];

afterEach(() => {
  paper?.destroy();
  paper = undefined;
  canvas?.remove();
  for (const bitmap of bitmaps.splice(0)) bitmap.close();
  vi.restoreAllMocks();
});

function nextFrame(action = () => paper.requestRender()) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      paper.removeEventListener('frame', frame);
      paper.removeEventListener('rendererror', error);
    };
    const frame = () => { cleanup(); resolve(); };
    const error = (event) => { cleanup(); reject(event.error); };
    paper.addEventListener('frame', frame);
    paper.addEventListener('rendererror', error);
    action();
  });
}

async function create(layers = [{ shaderSource: RED }]) {
  canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:73px;height:41px';
  document.body.append(canvas);
  paper = await N1Paper.create({ canvas, wasmUrl, layers });
  await nextFrame();
  return paper;
}

async function capture() {
  const bitmap = await paper.captureImage();
  bitmaps.push(bitmap);
  return bitmap;
}

function pixels(bitmap) {
  const output = document.createElement('canvas');
  output.width = bitmap.width;
  output.height = bitmap.height;
  const context = output.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, output.width, output.height).data;
}

function near(actual, expected) {
  actual.forEach((value, index) => expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(2));
}

test('现存帧取图不排帧，行对齐、通道顺序、透明度和独立 bitmap 正确', async () => {
  await create();
  const render = vi.spyOn(paper, 'requestRender');
  const configure = vi.spyOn(paper.renderer.context, 'configure');
  const frame = vi.fn();
  paper.addEventListener('frame', frame);
  const [first, second] = await Promise.all([capture(), capture()]);
  expect(first).not.toBe(second);
  expect([first.width, first.height]).toEqual([73, 41]);
  near(Array.from(pixels(first).slice(0, 4)), [128, 0, 0, 128]);
  near(Array.from(pixels(first).slice(-4)), [128, 0, 0, 128]);
  expect(render).not.toHaveBeenCalled();
  expect(configure).not.toHaveBeenCalled();
  expect(frame).not.toHaveBeenCalled();
  first.close();
  near(Array.from(pixels(second).slice(0, 4)), [128, 0, 0, 128]);
});

test('dirty 仍读取旧帧，已提交 readback 不被下一帧覆盖；无 dirty 不通知', async () => {
  await create();
  await paper.layers.active.getBrushMaterial().setShaderSource(BLUE);
  const old = capture();
  await nextFrame();
  const blue = await capture();
  near(Array.from(pixels(await old).slice(0, 4)), [128, 0, 0, 128]);
  expect(Array.from(pixels(blue).slice(0, 4))).toEqual([0, 0, 255, 255]);
  const frame = vi.fn();
  paper.addEventListener('frame', frame);
  paper.requestRender();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(frame).not.toHaveBeenCalled();
});

test('读取最后启用 Layer 的完整累计输出，全部禁用时为完整透明图像', async () => {
  await create([{ shaderSource: RED }, { shaderSource: GREEN_OVER }]);
  near(Array.from(pixels(await capture()).slice(0, 4)), [43, 85, 0, 192]);
  await nextFrame(() => paper.layers.items[1].setEnabled(false));
  near(Array.from(pixels(await capture()).slice(0, 4)), [128, 0, 0, 128]);
  await nextFrame(() => paper.layers.items[0].setEnabled(false));
  const transparent = await capture();
  expect([transparent.width, transparent.height]).toEqual([73, 41]);
  expect(pixels(transparent).every((byte) => byte === 0)).toBe(true);
});

test('resize/删除输出 Layer 使现存输出失效，已提交截图保留旧尺寸', async () => {
  await create([{ shaderSource: RED }, { shaderSource: BLUE }]);
  const old = capture();
  const resized = nextFrame(() => paper.resize(31, 17));
  await expect(paper.captureImage()).rejects.toThrow('No valid rendered');
  await resized;
  expect([(await old).width, (await old).height]).toEqual([73, 41]);
  const image = await capture();
  expect([image.width, image.height]).toEqual([31, 17]);
  const removed = nextFrame(() => paper.layers.remove(paper.layers.items[1]));
  await expect(paper.captureImage()).rejects.toThrow('No valid rendered');
  await removed;
  near(Array.from(pixels(await capture()).slice(0, 4)), [128, 0, 0, 128]);
});

test('replacement/destroy 拒绝取图，销毁会结束已提交但未完成的截图', async () => {
  await create();
  const replacement = paper.newPaper({ layers: [{ shaderSource: BLUE }] });
  await expect(paper.captureImage()).rejects.toThrow('replacement');
  await replacement;
  await nextFrame();
  const pending = paper.captureImage();
  paper.destroy();
  await expect(pending).rejects.toThrow('destroyed');
  await expect(paper.captureImage()).rejects.toThrow('destroyed');
});

test('真实 shader 时间冻结与恢复首帧像素一致，capture 保留申请时帧', async () => {
  const shader = `// @n1paper animation on
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(f32(n1_time().x % 256u) / 255.0, f32(n1_time().y % 256u) / 255.0, 0.0, 1.0);
}`;
  await create([{ shaderSource: shader }]);
  const context = paper.renderer.context;
  const configure = vi.spyOn(context, 'configure');
  paper.animation.pause();
  const timeUs = 0x1_0000_0000 + 127;
  await nextFrame(() => paper.animation.setTime(timeUs));
  expect(paper.animation.getTime()).toBe(timeUs);
  const saved = capture();
  // The independent readback must retain the original shader time.
  await nextFrame(() => paper.animation.setTime(timeUs + 100));
  near(Array.from(pixels(await saved).slice(0, 4)), [127, 1, 0, 255]);
  await nextFrame(() => paper.animation.setTime(timeUs));
  expect(Array.from(pixels(await capture()))).toEqual(Array.from(pixels(await saved)));
  expect(paper.renderer.context).toBe(context);
  expect(configure).not.toHaveBeenCalled();
});
