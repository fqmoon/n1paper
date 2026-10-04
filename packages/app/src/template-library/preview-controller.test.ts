// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import type { PaperEvent, PaperEventListener } from 'n1paper';
import { TemplatePreviewController, type PreviewPaper } from './preview-controller';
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
  return { uuid, name: uuid, shaderSource, shaderApiVersion: 7, source: 'user' };
}

function mockPaper() {
  const listeners = new Map<string, Set<PaperEventListener>>();
  let source = 'default';
  let dirty = true;
  const images: ImageBitmap[] = [];
  const emit = (event: PaperEvent) => { for (const listener of [...(listeners.get(event.type) ?? [])]) void listener(event); };
  const material = {
    setShaderSource: vi.fn(async (next: string) => { if (source !== next) dirty = true; source = next; }),
    getShaderApiVersion: () => 7,
    isUsingFallbackPipeline: vi.fn(() => false),
    getShaderCompilationDiagnostics: () => [{ message: 'invalid WGSL', line: null, column: null }],
  };
  const captureImage = vi.fn(async () => {
    const image = { width: 278, height: 166, close: vi.fn() } as unknown as ImageBitmap;
    images.push(image);
    return image;
  });
  const paper = {
    layers: { active: { getBrushMaterial: () => material } },
    resize: vi.fn(), setAnimationFrameRate: vi.fn(), beginStroke: vi.fn(), addStrokePoint: vi.fn(), endStroke: vi.fn(),
    destroy: vi.fn(), captureImage,
    addEventListener: (type: string, listener: PaperEventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: PaperEventListener) => { listeners.get(type)?.delete(listener); },
    requestRender: vi.fn(() => queueMicrotask(() => {
      if (!dirty) return;
      dirty = false;
      emit({ type: 'frame', source: 'renderer' });
    })),
  } as unknown as PreviewPaper;
  return { paper, material, emit, images, captureImage, listeners };
}

function session(factory: (canvas: HTMLCanvasElement) => Promise<PreviewPaper>) {
  const controller = new TemplatePreviewController(factory, { width: 278, height: 166 }, vi.fn());
  sessions.push(controller);
  return controller;
}

async function ready(controller: TemplatePreviewController, value: ShaderTemplate) {
  await vi.waitFor(() => expect(controller.get(value)?.status).toBe('ready'));
  return controller.get(value)!;
}

test('单 Paper 串行生成，相同源码直接取现存帧，rename 保留 bitmap，删除/更新释放', async () => {
  const mock = mockPaper();
  const create = vi.fn(async () => mock.paper);
  const controller = session(create);
  const a = template('a', 'shared');
  const b = template('b', 'shared');
  controller.sync([a, b]);
  const first = await ready(controller, a);
  const second = await ready(controller, b);
  expect(create).toHaveBeenCalledOnce();
  expect(mock.paper.setAnimationFrameRate).toHaveBeenCalledWith(0);
  expect(mock.paper.resize).toHaveBeenCalledWith(278, 166);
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
