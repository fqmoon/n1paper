// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { SHADER_API_VERSION, type PaperEvent, type PaperEventListener } from 'n1paper';
import { TemplatePreviewController, type PreviewPaper, type PreviewSize } from './preview-controller';
import type { ShaderTemplate } from './types';

const sessions: TemplatePreviewController[] = [];
afterEach(() => { sessions.splice(0).forEach((session) => session.dispose()); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function template(uuid: string, shaderSource = uuid): ShaderTemplate {
  return { uuid, name: uuid, shaderSource, shaderApiVersion: SHADER_API_VERSION, source: 'user' };
}

function mockPaper() {
  const listeners = new Map<string, Set<PaperEventListener>>();
  let source = 'default';
  let dirty = true;
  let animationTime = 0;
  let renderedTime: number | null = null;
  const images: ImageBitmap[] = [];
  const emit = (event: PaperEvent) => {
    if (event.type === 'frame') renderedTime = event.animationTimeUs;
    if (event.type === 'rendererror') renderedTime = null;
    for (const listener of [...(listeners.get(event.type) ?? [])]) void listener(event); };
  const material = {
    setShaderSource: vi.fn(async (next: string) => { if (source !== next) dirty = true; source = next; }),
    getShaderApiVersion: () => SHADER_API_VERSION,
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: () => [{ message: 'invalid WGSL', line: null, column: null }],
    getShaderParameterWarnings: () => [],
  };
  const captureImage = vi.fn(async () => {
    const image = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
    images.push(image);
    return image;
  });
  const paper = {
    layers: { active: { getBrushMaterial: () => material } },
    resize: vi.fn(), beginStroke: vi.fn(), addStrokePoint: vi.fn(), endStroke: vi.fn(),
    destroy: vi.fn(), captureImage,
    animation: {
      setFrameRate: vi.fn(),
      setTime: vi.fn((timeUs: number) => { animationTime = timeUs; dirty = true; }),
      getTime: () => animationTime,
      resume: vi.fn(),
    },
    addEventListener: (type: string, listener: PaperEventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: PaperEventListener) => { listeners.get(type)?.delete(listener); },
    requestRender: vi.fn(() => queueMicrotask(() => {
      if (!dirty) return;
      dirty = false;
      emit({ type: 'frame', source: 'renderer', realTimeUs: Date.now() * 1000, animationTimeUs: animationTime });
    })),
  } as unknown as PreviewPaper;
  paper.animation.pause = vi.fn(() => {
    if (renderedTime !== null) animationTime = renderedTime;
    dirty = true;
  });
  return { paper, material, emit, images, captureImage, listeners };
}

function session(factory: (canvas: HTMLCanvasElement) => Promise<PreviewPaper>, size: PreviewSize = { width: 278, height: 166, cssWidth: 222, cssHeight: 133 }) {
  const controller = new TemplatePreviewController(factory, size, vi.fn());
  sessions.push(controller);
  return controller;
}

async function ready(controller: TemplatePreviewController, value: ShaderTemplate) {
  await vi.waitFor(() => expect(controller.get(value)?.status).toBe('ready'));
  return controller.get(value)!;
}

test('单 Paper 串行生成，相同源码直接取现存帧，rename 保留 bitmap，删除/更新释放', async () => {
  const mock = mockPaper();
  const create = vi.fn(async (_canvas: HTMLCanvasElement) => mock.paper);
  const controller = session(create);
  const a = template('a', 'shared');
  const b = template('b', 'shared');
  controller.sync([a, b]);
  const first = await ready(controller, a);
  const second = await ready(controller, b);
  expect(create).toHaveBeenCalledOnce();
  expect(mock.paper.animation.setFrameRate).toHaveBeenCalledWith(Infinity);
  expect(mock.paper.animation.pause).toHaveBeenCalled();
  expect(mock.paper.resize).toHaveBeenCalledWith(278, 166);
  // The offscreen host keeps the CSS size while backing/Paper use render pixels.
  const canvas = create.mock.calls[0][0];
  expect(canvas.width).toBe(278);
  expect(canvas.height).toBe(166);
  expect(canvas.parentElement?.style.width).toBe('222px');
  expect(canvas.parentElement?.style.height).toBe('133px');
  expect(mock.paper.requestRender).toHaveBeenCalledOnce();
  expect(first.bitmap).not.toBe(second.bitmap);
  controller.sync([{ ...a, name: 'renamed' }, b]);
  expect(controller.get(a)?.bitmap).toBe(first.bitmap);
  const changed = { ...a, shaderSource: 'new' };
  controller.sync([changed]);
  expect(first.bitmap!.close).toHaveBeenCalledOnce();
  expect(second.bitmap!.close).toHaveBeenCalledOnce();
  await ready(controller, changed);
  controller.dispose();
  expect(mock.paper.destroy).toHaveBeenCalledOnce();
  mock.images.forEach((image) => expect(image.close).toHaveBeenCalledOnce());
});

test('倍率不为 1 时离屏宿主按 CSS 尺寸布局，backing 与 Paper resize 使用渲染尺寸', async () => {
  const mock = mockPaper();
  const create = vi.fn(async (_canvas: HTMLCanvasElement) => mock.paper);
  const controller = session(create, { width: 417, height: 249, cssWidth: 278, cssHeight: 166 });
  const a = template('a');
  controller.sync([a]);
  await ready(controller, a);
  const canvas = create.mock.calls[0][0];
  expect(mock.paper.resize).toHaveBeenCalledWith(417, 249);
  expect(canvas.width).toBe(417);
  expect(canvas.height).toBe(249);
  expect(canvas.style.width).toBe('100%');
  expect(canvas.parentElement?.style.width).toBe('278px');
  expect(canvas.parentElement?.style.height).toBe('166px');
});

test('截图进行中内容 A → B → A，不提交旧 A，迟到 bitmap 关闭', async () => {
  const mock = mockPaper();
  const pending = deferred<ImageBitmap>();
  mock.captureImage.mockImplementationOnce(() => pending.promise);
  const controller = session(async () => mock.paper);
  const a = template('a');
  controller.sync([a]);
  await vi.waitFor(() => expect(mock.captureImage).toHaveBeenCalledOnce());
  controller.sync([{ ...a, shaderSource: 'b' }]);
  controller.sync([a]);
  const stale = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
  pending.resolve(stale);
  const current = await ready(controller, a);
  expect(stale.close).toHaveBeenCalledOnce();
  expect(current.bitmap).not.toBe(stale);
  expect(mock.paper.requestRender).toHaveBeenCalledOnce();
});

test('初始化中关闭：迟到 Paper 立即销毁，不再写 fixture 或创建缓存', async () => {
  const pending = deferred<PreviewPaper>();
  const create = vi.fn((_canvas: HTMLCanvasElement) => pending.promise);
  const controller = session(create);
  controller.sync([template('a')]);
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  const canvas = create.mock.calls[0][0] as HTMLCanvasElement;
  controller.dispose();
  expect(canvas.isConnected).toBe(false);
  const mock = mockPaper();
  pending.resolve(mock.paper);
  await vi.waitFor(() => expect(mock.paper.destroy).toHaveBeenCalledOnce());
  expect(mock.paper.beginStroke).not.toHaveBeenCalled();
  expect(mock.captureImage).not.toHaveBeenCalled();
});

test('读图失败不阻断相同源码后续条目；fallback 图和 diagnostics 保留', async () => {
  const mock = mockPaper();
  mock.captureImage.mockRejectedValueOnce(new Error('readback failed'));
  mock.material.isUsingFallbackPipeline.mockReturnValue(true);
  const controller = session(async () => mock.paper);
  const a = template('a', 'shared');
  const b = template('b', 'shared');
  controller.sync([a, b]);
  const result = await ready(controller, b);
  expect(controller.get(a)?.status).toBe('error');
  expect(controller.get(a)?.warning).toContain('readback failed');
  expect(result.warning).toContain('invalid WGSL');
  expect(result.bitmap).toBeDefined();
  expect(mock.paper.requestRender).toHaveBeenCalledOnce();
});

test('兼容区间内的旧模板不产生 API 不匹配警告，区间外才警告', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const compatible = { ...template('compatible'), shaderApiVersion: 20 };
  const outdated = { ...template('outdated'), shaderApiVersion: 19 };
  controller.sync([compatible, outdated]);
  const ok = await ready(controller, compatible);
  expect(ok.warning ?? '').not.toContain('不一致');
  const rejected = await ready(controller, outdated);
  expect(rejected.warning).toContain('Shader API 19');
});

test('编译失败后仍能复用前一源码，渲染失败会结束等待并继续队列', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  controller.sync([a]);
  await ready(controller, a);
  mock.material.setShaderSource.mockRejectedValueOnce(new Error('commit failed'));
  const bad = template('bad');
  const same = template('same', 'a');
  controller.sync([a, bad, same]);
  await ready(controller, same);
  expect(controller.get(bad)?.warning).toContain('commit failed');
  expect(mock.paper.requestRender).toHaveBeenCalledOnce();

  vi.mocked(mock.paper.requestRender).mockImplementationOnce(() => {
    mock.emit({ type: 'rendererror', source: 'renderer', error: new Error('composition failed') });
  });
  const failed = template('failed');
  const after = template('after');
  controller.sync([failed, after]);
  await ready(controller, after);
  expect(controller.get(failed)?.warning).toContain('composition failed');
});

test('等待帧期间 device loss 结束会话，解除监听并销毁 Paper', async () => {
  const mock = mockPaper();
  vi.mocked(mock.paper.requestRender).mockImplementation(() => undefined);
  const controller = session(async () => mock.paper);
  const a = template('a');
  controller.sync([a]);
  await vi.waitFor(() => expect(mock.paper.requestRender).toHaveBeenCalledOnce());
  mock.emit({ type: 'devicelost', source: 'device', reason: 'unknown', message: 'lost' });
  expect(controller.get(a)?.status).toBe('error');
  expect(mock.paper.destroy).toHaveBeenCalledOnce();
  expect([...mock.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
  controller.dispose();
  expect(mock.paper.destroy).toHaveBeenCalledOnce();
});

test('关闭后的迟到截图直接关闭，不提交缓存', async () => {
  const mock = mockPaper();
  const pending = deferred<ImageBitmap>();
  mock.captureImage.mockImplementationOnce(() => pending.promise);
  const controller = session(async () => mock.paper);
  controller.sync([template('a')]);
  await vi.waitFor(() => expect(mock.captureImage).toHaveBeenCalledOnce());
  controller.dispose();
  const stale = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
  pending.resolve(stale);
  await vi.waitFor(() => expect(stale.close).toHaveBeenCalledOnce());
  expect(controller.get(template('a'))).toBeUndefined();
});

test('Paper cleanup 抛错也移除 host 并释放所有缓存 bitmap', async () => {
  const mock = mockPaper();
  const create = vi.fn(async (_canvas: HTMLCanvasElement) => mock.paper);
  const controller = session(create);
  const a = template('a');
  controller.sync([a]);
  const result = await ready(controller, a);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(mock.paper.destroy).mockImplementation(() => { throw new Error('cleanup failed'); });
  try {
    controller.dispose();
    expect(create.mock.calls[0][0].isConnected).toBe(false);
    expect(result.bitmap!.close).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  } finally { error.mockRestore(); }
});

const cardHosts: HTMLElement[] = [];
afterEach(() => { cardHosts.splice(0).forEach((host) => host.remove()); });
function attach(controller: TemplatePreviewController, uuid: string): HTMLElement {
  const host = document.createElement('span');
  document.body.append(host);
  cardHosts.push(host);
  controller.setHost(uuid, host);
  return host;
}
async function playing(mock: ReturnType<typeof mockPaper>, host: HTMLElement) {
  await vi.waitFor(() => expect(host.querySelector('canvas')).not.toBeNull());
  expect(mock.paper.animation.setFrameRate).toHaveBeenLastCalledWith(Infinity);
  expect(mock.paper.animation.resume).toHaveBeenCalled();
}

test('菜单优先于 hover，同一目标不重启，关闭恢复最新 hover', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  const b = template('b');
  controller.sync([a, b]);
  await ready(controller, b);
  const hostA = attach(controller, 'a');
  const hostB = attach(controller, 'b');
  controller.hover('a');
  await playing(mock, hostA);
  const resumes = vi.mocked(mock.paper.animation.resume).mock.calls.length;
  const captures = mock.captureImage.mock.calls.length;
  controller.setMenuTarget('a');
  controller.leave('a');
  controller.hover('b');
  await Promise.resolve();
  expect(hostA.querySelector('canvas')).not.toBeNull();
  expect(hostB.querySelector('canvas')).toBeNull();
  expect(mock.paper.animation.resume).toHaveBeenCalledTimes(resumes);
  expect(mock.captureImage).toHaveBeenCalledTimes(captures);
  controller.setMenuTarget(null);
  await playing(mock, hostB);
  expect(mock.captureImage).toHaveBeenCalledTimes(captures + 1);
});

test('无 hover 时菜单播放，关闭暂停并续播，删除菜单目标恢复 hover', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  const b = template('b');
  controller.sync([a, b]);
  await ready(controller, b);
  const hostA = attach(controller, 'a');
  const hostB = attach(controller, 'b');
  controller.setMenuTarget('a');
  await playing(mock, hostA);
  mock.emit({ type: 'frame', source: 'renderer', realTimeUs: 10000, animationTimeUs: 12345 });
  controller.setMenuTarget(null);
  await vi.waitFor(() => expect(hostA.querySelector('canvas')).toBeNull());
  expect(controller.get(a)!.timeUs).toBe(12345);
  controller.setMenuTarget('a');
  await playing(mock, hostA);
  expect(mock.paper.animation.getTime()).toBe(12345);
  controller.hover('b');
  controller.sync([b]);
  await playing(mock, hostB);
});

test('菜单目标编译期间关闭不启动迟到播放，fallback 菜单不回退到 hover', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  const b = template('b');
  controller.sync([a, b]);
  await ready(controller, b);
  const hostA = attach(controller, 'a');
  const hostB = attach(controller, 'b');
  const gate = deferred<void>();
  mock.material.setShaderSource.mockImplementationOnce(async () => { await gate.promise; });
  controller.setMenuTarget('a');
  controller.setMenuTarget(null);
  gate.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(mock.paper.animation.resume).not.toHaveBeenCalled();
  expect(hostA.querySelector('canvas')).toBeNull();
  mock.material.isUsingFallbackPipeline.mockReturnValue(true);
  const fallback = template('fallback');
  attach(controller, 'fallback');
  controller.sync([a, b, fallback]);
  await ready(controller, fallback);
  controller.setMenuTarget('fallback');
  controller.hover('b');
  await Promise.resolve();
  expect(hostB.querySelector('canvas')).toBeNull();
  controller.setMenuTarget(null);
  mock.material.isUsingFallbackPipeline.mockReturnValue(false);
  await playing(mock, hostB);
});

test('A → B → A 各自保存实际输出时间，播放不逐帧 capture，canvas 身份与尺寸稳定', async () => {
  const mock = mockPaper();
  const create = vi.fn(async (_canvas: HTMLCanvasElement) => mock.paper);
  const controller = session(create);
  const a = template('a');
  const b = template('b');
  controller.sync([a, b]);
  await ready(controller, b);
  const initial = controller.get(a)!.timeUs;
  expect(initial).toBe(0);
  const hostA = attach(controller, 'a');
  const hostB = attach(controller, 'b');
  controller.hover('a');
  await playing(mock, hostA);
  const canvas = hostA.querySelector('canvas');
  const count = mock.captureImage.mock.calls.length;
  for (let frame = 1; frame <= 20; frame++) mock.emit({ type: 'frame', source: 'renderer', realTimeUs: Date.now() * 1000, animationTimeUs: initial + frame * 1000 });
  expect(mock.captureImage).toHaveBeenCalledTimes(count);
  controller.hover('b');
  expect(mock.paper.animation.pause).toHaveBeenCalled();
  await playing(mock, hostB);
  expect(hostB.querySelector('canvas')).toBe(canvas);
  expect(controller.get(a)!.timeUs).toBe(initial + 20000);
  expect(mock.captureImage).toHaveBeenCalledTimes(count + 1);
  mock.emit({ type: 'frame', source: 'renderer', realTimeUs: Date.now() * 1000, animationTimeUs: initial + 7000 });
  controller.hover('a');
  await playing(mock, hostA);
  expect(controller.get(b)!.timeUs).toBe(initial + 7000);
  // The hidden first output is frozen at A's last submitted shader time.
  expect(mock.paper.animation.getTime()).toBe(initial + 20000);
  expect(mock.paper.animation.resume).toHaveBeenCalledTimes(3);
  expect(create).toHaveBeenCalledOnce();
  expect(mock.paper.resize).toHaveBeenCalledOnce();
  expect(canvas!.width).toBe(278);
  expect(canvas!.height).toBe(166);
});

test('暂停 readback 中 A → B → C，先复制 A，仅 C 启动动画', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const values = ['a', 'b', 'c'].map((uuid) => template(uuid));
  controller.sync(values);
  await ready(controller, values[2]);
  const [hostA, hostB, hostC] = values.map((value) => attach(controller, value.uuid));
  controller.hover('a');
  await playing(mock, hostA);
  const pending = deferred<ImageBitmap>();
  mock.captureImage.mockImplementationOnce(() => pending.promise);
  const before = mock.material.setShaderSource.mock.calls.length;
  controller.hover('b');
  controller.hover('c');
  expect(mock.material.setShaderSource.mock.calls).toHaveLength(before);
  expect(hostB.querySelector('canvas')).toBeNull();
  const image = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
  pending.resolve(image);
  await playing(mock, hostC);
  expect(mock.material.setShaderSource.mock.calls.slice(before).map(([source]) => source)).toEqual(['c']);
  expect(controller.get(values[0])!.bitmap).toBe(image);
});

test('静态生成期间 Hover 优先，失去 Hover 的编译结果不启动播放', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  const b = template('b');
  const c = template('c');
  const gate = deferred<void>();
  mock.material.setShaderSource.mockImplementationOnce(async () => { await gate.promise; });
  controller.sync([a, b, c]);
  const hostB = attach(controller, 'b');
  const hostC = attach(controller, 'c');
  await vi.waitFor(() => expect(mock.material.setShaderSource).toHaveBeenCalledOnce());
  controller.hover('b');
  controller.hover('c');
  gate.resolve();
  await playing(mock, hostC);
  expect(mock.material.setShaderSource.mock.calls.map(([source]) => source)).toEqual(['a', 'c']);
  expect(hostB.querySelector('canvas')).toBeNull();
  expect(controller.get(b)!.status).toBe('pending');
  controller.leave('c');
  await ready(controller, b);
});

test('失焦暂停，恢复不补算；rename 保留位置，更新重置，host 卸载停止', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  controller.sync([a]);
  await ready(controller, a);
  const host = attach(controller, 'a');
  controller.hover('a');
  await playing(mock, host);
  const pausedTime = controller.get(a)!.timeUs + 54321;
  mock.emit({ type: 'frame', source: 'renderer', realTimeUs: Date.now() * 1000, animationTimeUs: pausedTime });
  window.dispatchEvent(new Event('blur'));
  await vi.waitFor(() => expect(host.querySelector('canvas')).toBeNull());
  expect(controller.get(a)!.timeUs).toBe(pausedTime);
  controller.sync([{ ...a, name: 'renamed' }]);
  expect(controller.get(a)!.timeUs).toBe(pausedTime);
  window.dispatchEvent(new Event('focus'));
  await playing(mock, host);
  expect(mock.paper.animation.getTime()).toBe(pausedTime);
  controller.setHost('a', null);
  expect(host.querySelector('canvas')).toBeNull();
  expect(mock.paper.animation.pause).toHaveBeenCalled();
  const changed = { ...a, shaderSource: 'updated' };
  controller.sync([changed]);
  await ready(controller, changed);
  expect(controller.get(changed)!.timeUs).toBeLessThan(pausedTime);
  controller.sync([]);
  expect(controller.get(changed)).toBeUndefined();
});

test('fallback 不启动动画，播放中 rendererror 停止且保留静态预览', async () => {
  const mock = mockPaper();
  const controller = session(async () => mock.paper);
  const a = template('a');
  controller.sync([a]);
  await ready(controller, a);
  const host = attach(controller, 'a');
  controller.hover('a');
  await playing(mock, host);
  mock.emit({ type: 'rendererror', source: 'renderer', error: new Error('failed frame') });
  expect(mock.paper.animation.pause).toHaveBeenCalled();
  expect(host.querySelector('canvas')).toBeNull();
  expect(controller.get(a)!.status).toBe('error');
  expect(controller.get(a)!.bitmap).toBeDefined();
  mock.material.isUsingFallbackPipeline.mockReturnValue(true);
  const b = template('b');
  attach(controller, 'b');
  controller.sync([b]);
  controller.hover('b');
  await ready(controller, b);
  expect(mock.paper.animation.pause).toHaveBeenCalled();
  expect(controller.get(b)!.fallback).toBe(true);
});

test('页面隐藏暂停，暂停截图未完成时删除与关闭会安全释放迟到图像', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  try {
    const mock = mockPaper();
    const controller = session(async () => mock.paper);
    const a = template('a');
    controller.sync([a]);
    await ready(controller, a);
    const host = attach(controller, 'a');
    controller.hover('a');
    await playing(mock, host);
    const pending = deferred<ImageBitmap>();
    mock.captureImage.mockImplementationOnce(() => pending.promise);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(mock.paper.animation.pause).toHaveBeenCalled();
    controller.sync([]);
    controller.dispose();
    expect(host.querySelector('canvas')).toBeNull();
    expect(mock.paper.destroy).toHaveBeenCalledOnce();
    const stale = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
    pending.resolve(stale);
    await vi.waitFor(() => expect(stale.close).toHaveBeenCalledOnce());
    expect([...mock.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
  } finally { hidden.mockRestore(); focused.mockRestore(); }
});
