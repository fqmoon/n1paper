// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
// Use the built public SDK and real WASM; source tests otherwise mock the core.
import { N1Paper } from '../dist/n1paper.js';
import wasmUrl from '../dist/n1paper-core.wasm?url';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './paper-file/container.ts';
import { decodeLayerFile } from './paper-file/layer-file.ts';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.ts';

const RED = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.25, 0.0, 0.0, 0.5); }';
const BLUE = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0, 0.0, 1.0, 1.0); }';
const GREEN_OVER = '@fragment fn n1_fragment_main(@builtin(position) p: vec4f) -> @location(0) vec4f { return vec4f(0.0, 0.25, 0.0, 0.5) + n1_previous_color(p.xy) * 0.5; }';
const PARAMETER_SHADER = `/* @n1paper meta
n1_param_ink color #0000FFFF
n1_param_gain f32 0.5 min=0 max=1
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(n1_param_ink().rgb * n1_param_gain(), 1.0);
}`;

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
    const frame = (event) => { cleanup(); resolve(event); };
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

test('动画时间冻结与恢复首帧像素一致，capture 保留申请时帧', async () => {
  const shader = `/* @n1paper meta
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(f32(n1_animation_time().x % 256u) / 255.0, f32(n1_animation_time().y % 256u) / 255.0, 0.0, 1.0);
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


test('GPU 独立读取真实时间与动画时间，暂停与 seek 不控制系统时钟', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1700000000123);
  const shader = `/* @n1paper meta
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  let real = n1_real_time();
  let animation = n1_animation_time();
  return vec4f(f32(real.x % 256u), f32(real.y % 256u), f32(animation.x % 256u), 255.0) / 255.0;
}`;
  await create([{ shaderSource: shader }]);
  paper.animation.pause();
  await nextFrame(() => paper.animation.setTime(127));
  const real = 1700000000123000;
  near(Array.from(pixels(await capture()).slice(0, 4)), [real % 256, Math.floor(real / 0x1_0000_0000) % 256, 127, 255]);
  now.mockReturnValue(1700000000999);
  const frame = await nextFrame();
  expect(frame.realTimeUs).toBe(1700000000999000);
  expect(frame.animationTimeUs).toBe(127);
  const nextReal = frame.realTimeUs;
  near(Array.from(pixels(await capture()).slice(0, 4)), [nextReal % 256, Math.floor(nextReal / 0x1_0000_0000) % 256, 127, 255]);
});

test('load 与 newPaper 成功首帧动画归零，保留暂停和 FPS 配置', async () => {
  const shader = `/* @n1paper meta
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(f32(n1_animation_time().x % 256u) / 255.0, 0.0, 0.0, 1.0);
}`;
  await create([{ shaderSource: shader }]);
  paper.animation.pause();
  paper.animation.setFrameRate(30);
  const bytes = paper.exportPaperFile();
  for (const replace of [() => paper.importPaperFile(bytes), () => paper.newPaper({ layers: [{ shaderSource: shader }] })]) {
    await nextFrame(() => paper.animation.setTime(127));
    await replace();
    const first = await nextFrame();
    expect(first.animationTimeUs).toBe(0);
    expect(paper.animation.getTime()).toBe(0);
    expect(paper._animationFrameRate).toBe(30);
    const later = await nextFrame();
    expect(later.animationTimeUs).toBe(0);
    near(Array.from(pixels(await capture()).slice(0, 4)), [0, 0, 0, 255]);
  }
});

test.each([13, 14, 15])('真实 WASM 保留 API v%s 文稿的笔画，重新导出后按当前声明协议加载', async (shaderApiVersion) => {
  await create([{}]);
  await nextFrame(() => {
    paper.beginStroke({ x: 0.25, y: -0.25, radius: 0.05 });
    paper.addStrokePoint({ x: 0.35, y: -0.35, radius: 0.04 });
    paper.endStroke();
  });
  const currentVersion = paper.layers.active.getBrushMaterial().getShaderApiVersion();
  const original = decodePaperFile(paper.exportPaperFile());
  const storedLayer = original.layers[0];
  const expected = decodeLayerFile(storedLayer.file);
  expect(expected.pointsData.byteLength).toBeGreaterThanOrEqual(24);
  expect(expected.strokesData.byteLength).toBe(16);
  expect(expected.timeline.pos).toBeGreaterThan(0);

  const container = decodeContainer(storedLayer.file);
  const descriptor = decodeJsonPayload(container.payloads[0]);
  const legacySource = descriptor.brushMaterial.shaderSource
    .replace('/* @n1paper meta', '/* @n1paper params')
    .replace('\ntitle ', '\nmeta ');
  descriptor.brushMaterial.shaderApiVersion = shaderApiVersion;
  descriptor.brushMaterial.shaderSource = legacySource;
  descriptor.brushMaterial.parameterValues = { n1_param_color: '#FF0000FF' };
  storedLayer.file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });

  let file = encodePaperFile(original);
  for (const firstImport of [true, false]) {
    const result = await paper.importPaperFile(file);
    expect(result.shaderVersionWarnings).toEqual(firstImport ? [{
      layerId: storedLayer.id,
      fileShaderApiVersion: shaderApiVersion,
      materialShaderApiVersion: currentVersion,
    }] : []);
    // A legacy schema is never parsed against the current ABI, so its saved values
    // are not recovered and must not add unknown-parameter noise.
    expect(result.shaderParameterWarnings).toEqual([]);
    const material = paper.layers.active.getBrushMaterial();
    expect(material.getShaderSource()).toBe(legacySource);
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getParameterDefinitions()).toEqual([]);
    expect(material.getParameterValues()).toEqual({});
    expect(material.getShaderCompilationDiagnostics()).toEqual([
      expect.objectContaining({ message: expect.stringContaining(firstImport ? 'incompatible' : 'metadata block marker') }),
    ]);
    await nextFrame();
    expect(pixels(await capture()).some((value, index) => index % 4 === 3 && value > 0)).toBe(true);

    file = paper.exportPaperFile();
    const restored = decodePaperFile(file);
    expect(restored.activeLayerId).toBe(original.activeLayerId);
    expect(restored.layers.map(({ id }) => id)).toEqual([storedLayer.id]);
    const layer = decodeLayerFile(restored.layers[0].file);
    expect(layer.pointsData).toEqual(expected.pointsData);
    expect(layer.strokesData).toEqual(expected.strokesData);
    expect(layer.timeline).toEqual(expected.timeline);
    expect(layer.brushMaterial).toMatchObject({
      shaderApiVersion: currentVersion,
      shaderSource: legacySource,
      parameterValues: {},
    });
  }
});

test('真实 WASM 多层文稿逐层恢复参数，合法值参与渲染且笔画完整保留', async () => {
  await create([{}, { shaderSource: PARAMETER_SHADER }]);
  await nextFrame(() => {
    paper.layers.activate(paper.layers.items[0]);
    paper.beginStroke({ x: 0.25, y: -0.25, radius: 0.05 });
    paper.addStrokePoint({ x: 0.35, y: -0.35, radius: 0.04 });
    paper.endStroke();
  });
  const original = decodePaperFile(paper.exportPaperFile());
  const expectedStrokes = decodeLayerFile(original.layers[0].file);
  expect(expectedStrokes.pointsData.byteLength).toBeGreaterThanOrEqual(24);
  expect(expectedStrokes.strokesData.byteLength).toBeGreaterThan(0);

  // One saved value is legal but not the default, one is unusable and two names cannot
  // be recovered. Only the shader layer carries them; the stroke layer stays untouched.
  const storedLayer = original.layers[1];
  const container = decodeContainer(storedLayer.file);
  const descriptor = decodeJsonPayload(container.payloads[0]);
  expect(descriptor.brushMaterial.shaderSource).toBe(PARAMETER_SHADER);
  descriptor.brushMaterial.parameterValues = {
    n1_param_ink: '#00ff00ff',
    n1_param_gain: 4,
    n1_param_ghost: 1,
    'not a param': true,
  };
  storedLayer.file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });

  const result = await paper.importPaperFile(encodePaperFile(original));
  expect(result.shaderVersionWarnings).toEqual([]);
  expect(result.shaderParameterWarnings.map(({ layerId, code, parameterName }) => [layerId, code, parameterName])).toEqual([
    [storedLayer.id, 'invalid-value', 'n1_param_gain'],
    [storedLayer.id, 'unknown-parameter', 'n1_param_ghost'],
    [storedLayer.id, 'invalid-name', 'not a param'],
  ]);
  expect(result.shaderParameterWarnings.every((warning) => typeof warning.message === 'string' && warning.message.length > 0)).toBe(true);
  expect(Object.isFrozen(result.shaderParameterWarnings)).toBe(true);
  expect(result.shaderParameterWarnings.every((warning) => Object.isFrozen(warning))).toBe(true);

  const material = paper.layers.items[1].getBrushMaterial();
  expect(material.getShaderSource()).toBe(PARAMETER_SHADER);
  expect(material.isUsingFallbackPipeline()).toBe(false);
  expect(material.getShaderCompilationDiagnostics()).toEqual([]);
  expect(material.getParameterDefinitions().map((definition) => definition.name))
    .toEqual(['n1_param_ink', 'n1_param_gain']);
  // The legal value is normalized and keeps its non-default value; the out-of-range one
  // uses the declared default instead of being clamped to the range maximum.
  expect(material.getParameterValues()).toEqual({ n1_param_ink: '#00FF00FF', n1_param_gain: 0.5 });

  // The restored colour and the defaulted gain actually reach the GPU output.
  await nextFrame();
  near(Array.from(pixels(await capture()).slice(0, 4)), [0, 128, 0, 255]);

  // Hiding the shader layer shows the stroke layer still rendered after the import.
  await nextFrame(() => paper.layers.items[1].setEnabled(false));
  expect(pixels(await capture()).some((value, index) => index % 4 === 3 && value > 0)).toBe(true);
  await nextFrame(() => paper.layers.items[1].setEnabled(true));

  const reexported = decodePaperFile(paper.exportPaperFile());
  const strokesAfterImport = decodeLayerFile(reexported.layers[0].file);
  expect(strokesAfterImport.pointsData).toEqual(expectedStrokes.pointsData);
  expect(strokesAfterImport.strokesData).toEqual(expectedStrokes.strokesData);
  expect(strokesAfterImport.timeline).toEqual(expectedStrokes.timeline);
  const layerAfterImport = decodeLayerFile(reexported.layers[1].file);
  expect(layerAfterImport.brushMaterial.shaderSource).toBe(PARAMETER_SHADER);
  expect(layerAfterImport.brushMaterial.shaderApiVersion).toBe(material.getShaderApiVersion());
  // Recovery is lossy on re-export: ignored names are gone and the broken value was
  // replaced by its default, so the saved collection holds only usable values.
  expect(layerAfterImport.brushMaterial.parameterValues).toEqual({ n1_param_ink: '#00FF00FF', n1_param_gain: 0.5 });

  // Re-importing the exported file recovers nothing and renders the same parameters.
  const again = await paper.importPaperFile(encodePaperFile(reexported));
  expect(again.shaderVersionWarnings).toEqual([]);
  expect(again.shaderParameterWarnings).toEqual([]);
  expect(paper.layers.items[1].getBrushMaterial().getParameterValues())
    .toEqual({ n1_param_ink: '#00FF00FF', n1_param_gain: 0.5 });
  await nextFrame();
  near(Array.from(pixels(await capture()).slice(0, 4)), [0, 128, 0, 255]);
  expect(decodeLayerFile(decodePaperFile(paper.exportPaperFile()).layers[0].file).pointsData)
    .toEqual(expectedStrokes.pointsData);
});

test('真实 WASM 中编译失败的 Layer 携带无法恢复的参数时仍可打开且无参数 warning', async () => {
  const broken = `/* @n1paper meta
n1_param_ink color #0000FFFF
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
  return vec4f(undefined_symbol);
}`;
  await create([{}, { shaderSource: broken }]);
  await nextFrame(() => {
    paper.layers.activate(paper.layers.items[0]);
    paper.beginStroke({ x: 0.25, y: -0.25, radius: 0.05 });
    paper.endStroke();
  });
  expect(paper.layers.items[1].getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
  const original = decodePaperFile(paper.exportPaperFile());
  const expectedStrokes = decodeLayerFile(original.layers[0].file);

  const storedLayer = original.layers[1];
  const container = decodeContainer(storedLayer.file);
  const descriptor = decodeJsonPayload(container.payloads[0]);
  descriptor.brushMaterial.parameterValues = { n1_param_ink: '#123456', n1_param_ghost: 1 };
  storedLayer.file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });

  const result = await paper.importPaperFile(encodePaperFile(original));
  // The failed source owns no editable parameters, so its saved values are neither
  // recovered nor reported; the original compile diagnostics explain the fallback.
  expect(result.shaderParameterWarnings).toEqual([]);
  expect(result.shaderVersionWarnings).toEqual([]);
  const material = paper.layers.items[1].getBrushMaterial();
  expect(material.getShaderSource()).toBe(broken);
  expect(material.isUsingFallbackPipeline()).toBe(true);
  expect(material.getShaderCompilationDiagnostics().length).toBeGreaterThan(0);
  expect(material.getParameterDefinitions()).toEqual([]);
  expect(material.getParameterValues()).toEqual({});

  await nextFrame();
  expect(pixels(await capture()).some((value, index) => index % 4 === 3 && value > 0)).toBe(true);

  const restored = decodePaperFile(paper.exportPaperFile());
  const layer = decodeLayerFile(restored.layers[1].file);
  expect(layer.brushMaterial.shaderSource).toBe(broken);
  expect(layer.brushMaterial.parameterValues).toEqual({});
  expect(decodeLayerFile(restored.layers[0].file).pointsData).toEqual(expectedStrokes.pointsData);
  expect(decodeLayerFile(restored.layers[0].file).strokesData).toEqual(expectedStrokes.strokesData);
});

test('真实默认 Stroke 有限切层提交最终透明度后停止调度，截图保留稳定画面', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000000);
  await create([{}, {}]);
  const alpha = (bitmap) => {
    const data = pixels(bitmap);
    let max = 0;
    for (let index = 3; index < data.length; index += 4) max = Math.max(max, data[index]);
    return max;
  };
  await nextFrame(() => {
    paper.beginStroke({ x: 0.25, y: -0.25, radius: 0.05 });
    paper.endStroke();
  });
  expect(alpha(await capture())).toBe(255);
  await nextFrame(() => paper.animation.setFrameRate(15));
  await nextFrame(() => paper.layers.activate(paper.layers.items[1]));
  // The fake Unix clock stays at the event time while actual RAF throttling runs.
  expect(alpha(await capture())).toBe(255);
  now.mockReturnValue(1000150);
  await nextFrame(() => {});
  expect(Math.abs(alpha(await capture()) - 179)).toBeLessThanOrEqual(2);
  now.mockReturnValue(1000400);
  await nextFrame(() => {});
  expect(Math.abs(alpha(await capture()) - 102)).toBeLessThanOrEqual(2);
  expect(paper._continuousRenderSource).toBeNull();
  expect(paper._renderScheduler.hasPendingFrame).toBe(false);
  const frames = vi.fn();
  paper.addEventListener('frame', frames);
  const position = paper.animation.getTime();
  paper.requestRender();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(frames).not.toHaveBeenCalled();
  expect(paper.animation.getTime()).toBe(position);
  expect(Math.abs(alpha(await capture()) - 102)).toBeLessThanOrEqual(2);
});
