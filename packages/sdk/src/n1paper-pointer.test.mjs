// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

vi.mock('#n1paper-core', () => ({ default: vi.fn() }));
vi.mock('./layer.ts', () => ({ Layer: class {} }));

import { N1Paper } from './n1paper.ts';
import { POINTER_DEVICE_MOUSE, POINTER_DEVICE_PEN, POINTER_ACTION_CONTACT, POINTER_ACTION_HOVER, TOOL_BRUSH, TOOL_ERASER, TOOL_NONE } from './pointer-state.ts';
import { LayerManager } from './layer-manager.ts';

const config = (pointer = false, continuous = false, duration = 0) => Object.freeze({
  n1_animation_continuous: continuous,
  n1_animation_layer_switch_time: duration,
  n1_animation_pointer: pointer,
  n1_persist_pixel: null, n1_persist_memory: null,
});
const hover = (x = 12, y = 24) => ({
  x, y, device: POINTER_DEVICE_MOUSE, action: POINTER_ACTION_HOVER,
  toolType: TOOL_BRUSH, toolSize: Math.fround(0.002),
});

/** Exercise real Paper, compositor and RAF scheduling without creating GPU resources. */
function withPaper(run, configs = [config(), config(true), config()]) {
  let nextHandle = 0;
  const pending = new Map();
  const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    pending.set(++nextHandle, callback);
    return nextHandle;
  });
  const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((handle) => pending.delete(handle));
  const renderer = {
    canvas: { width: 64, height: 64 },
    beginFrame: vi.fn(), endFrame: vi.fn(), clearCanvasTransparent: vi.fn(),
    getBaseTexture: () => ({ base: true }), destroy: vi.fn(),
  };
  const layers = configs.map((parameters, index) => ({
    persistTex: { index }, parameters, succeeds: true,
    _getShaderParameters() { return this.parameters; },
    _renderFullRebuild: vi.fn(function () { return this.succeeds; }),
    _resetPersist: vi.fn(), _advancePersist: vi.fn(), _handlePersistFailure: vi.fn(),
    getBrush: () => ({ baseWidth: 0.01 }), resize: vi.fn(), destroy: vi.fn(),
  }));
  const paper = new N1Paper({ canvas: renderer.canvas, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = renderer;
  paper.wasmModule = {};
  paper._layerManager = LayerManager.fromEntries(() => {}, layers.map((layer, index) => ({ id: `layer-${index}`, layer })));
  paper._createPaperLayers();
  const tick = (time = 0) => {
    expect(pending.size).toBe(1);
    const [handle, callback] = pending.entries().next().value;
    pending.delete(handle);
    callback(time);
  };
  const resetCalls = () => {
    renderer.beginFrame.mockClear(); renderer.endFrame.mockClear();
    for (const layer of layers) layer._renderFullRebuild.mockClear();
  };
  try {
    paper.requestRender(); tick(); resetCalls();
    run({ paper, renderer, layers, pending, tick, resetCalls });
  } finally {
    // Some tests deliberately emulate a stroke or replacement without real WASM.
    paper._activeTool = null;
    paper._replacement = null;
    paper.destroy();
    raf.mockRestore(); cancel.mockRestore();
  }
}

test('Pointer 高频输入合并一次 RAF、读取最新快照并只重建依赖图层后缀', () => {
  withPaper(({ paper, renderer, layers, pending, tick }) => {
    const content = vi.fn(); const view = vi.fn();
    paper.addEventListener('contentchange', content);
    paper.addEventListener('viewchange', view);
    for (let x = 0; x < 100; x++) paper.setPointerState(hover(x));
    expect(pending.size).toBe(1);
    expect(renderer.beginFrame).not.toHaveBeenCalled();
    expect(paper._continuousRenderSource).toBeNull();
    tick(1);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(1);
    expect(renderer.beginFrame.mock.calls[0][3]).toEqual(hover(99));
    expect(layers[0]._renderFullRebuild).not.toHaveBeenCalled();
    expect(layers[1]._renderFullRebuild).toHaveBeenCalledTimes(1);
    expect(layers[1]._renderFullRebuild.mock.calls[0][0]).toBe(layers[0].persistTex);
    expect(layers[2]._renderFullRebuild).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(0);
    expect(content).not.toHaveBeenCalled(); expect(view).not.toHaveBeenCalled();
    expect(paper._compositor.getDiagnostics().pointerDirtyFrom).toBeNull();
  });
});

test('没有依赖、已禁用依赖或未提交配置时不因 Pointer 请求帧', () => {
  withPaper(({ paper, layers, renderer, pending }) => {
    paper.setPointerState(hover());
    paper.clearPointerState();
    expect(pending.size).toBe(0);
    expect(renderer.beginFrame).not.toHaveBeenCalled();
    // A source under preparation is not the committed effective configuration.
    layers[0].candidate = config(true);
    paper.setPointerState(hover(30));
    expect(pending.size).toBe(0);
    expect(paper._compositor.animatedLayerCount).toBe(0);
  }, [config(), config()]);
  withPaper(({ paper, pending, tick, renderer, resetCalls }) => {
    paper.layers.items[1].setEnabled(false); tick(); resetCalls();
    paper.setPointerState(hover());
    expect(pending.size).toBe(0);
    expect(renderer.beginFrame).not.toHaveBeenCalled();
  });
});

test('无依赖时仍保存最新状态，新提交的 Pointer Shader 首帧读取它', () => {
  withPaper(({ paper, layers, renderer, pending, tick }) => {
    paper.setPointerState(hover(37));
    expect(pending.size).toBe(0);
    layers[1].parameters = config(true);
    // Mirror the existing committed-material invalidation callback.
    paper._invalidateLayer(layers[1]); paper.requestRender();
    tick(1);
    expect(renderer.beginFrame.mock.calls[0][3]).toEqual(hover(37));
  }, [config(), config()]);
});

test('快照复制、f32 去重与重复 clear 不产生额外重绘', () => {
  withPaper(({ paper, renderer, pending, tick }) => {
    const state = hover(0.1);
    paper.setPointerState(state);
    state.x = 100; state.device = 0xffff_ffff;
    tick(1);
    expect(renderer.beginFrame.mock.calls[0][3]).toEqual(hover(Math.fround(0.1)));
    paper.setPointerState(hover(Math.fround(0.1)));
    expect(pending.size).toBe(0);
    paper.clearPointerState(); tick(2);
    expect(renderer.beginFrame.mock.calls.at(-1)[3]).toEqual({
      ...hover(Math.fround(0.1)), action: 0, toolType: TOOL_NONE, toolSize: 0,
    });
    paper.clearPointerState();
    expect(pending.size).toBe(0);
  });
});

test('合法 u32 完整保留，包括未知设备枚举和最高状态值', () => {
  withPaper(({ paper, renderer, tick }) => {
    const state = {
      x: -200, y: 1000, device: 0xffff_ffff, action: 0x8000_0001,
      toolType: 0xffff_ffff, toolSize: Math.fround(0.5),
    };
    paper.setPointerState(state); tick(1);
    expect(renderer.beginFrame.mock.calls[0][3]).toEqual(state);
    paper.clearPointerState(); tick(2);
    expect(renderer.beginFrame.mock.calls.at(-1)[3]).toEqual({
      ...state, action: 0, toolType: TOOL_NONE, toolSize: 0,
    });
  });
});

test('非法输入原子拒绝且保留前一个合法快照', () => {
  withPaper(({ paper, renderer, pending, tick }) => {
    paper.setPointerState(hover()); tick(1);
    for (const invalid of [null, undefined, [],
      ...[NaN, Infinity, -Infinity, 1e100, '1', null].flatMap(value => [{ ...hover(), x: value }, { ...hover(), y: value }]),
      ...[-1, 0x1_0000_0000, 1.5, NaN, Infinity, '1', null].flatMap(value =>
        ['device', 'action', 'toolType'].map(field => ({ ...hover(), [field]: value }))),
    ]) expect(() => paper.setPointerState(invalid)).toThrow(TypeError);
    expect(pending.size).toBe(0);
    paper.requestRender(); tick(2);
    // An explicit request does not rebuild a clean static cache.
    expect(renderer.beginFrame).toHaveBeenCalledTimes(1);
    paper._compositor.invalidateFrom(0); paper.requestRender(); tick(3);
    expect(renderer.beginFrame.mock.calls.at(-1)[3]).toEqual(hover());
  });
});

test.each(['pause', 'zero'])('播放 %s 时 Pointer 普通重绘有效且时钟保持冻结', (mode) => {
  withPaper(({ paper, renderer, pending, tick, resetCalls }) => {
    paper.animation.setTime(1234); tick(1);
    if (mode === 'pause') { paper.animation.pause(); tick(2); }
    else paper.animation.setFrameRate(0);
    resetCalls();
    paper.setPointerState(hover()); tick(3);
    expect(renderer.beginFrame.mock.calls[0][1]).toEqual([1234, 0]);
    expect(renderer.beginFrame.mock.calls[0][2]).toBe(0);
    expect(paper.animation.getTime()).toBe(1234);
    expect(paper._continuousRenderSource).toBeNull();
    expect(pending.size).toBe(0);
  });
});

test('Drawing 期间可以设置和清理 Pointer，不改变 Drawing 状态', () => {
  withPaper(({ paper, renderer, tick }) => {
    paper._activeTool = 'draw';
    paper.setPointerState({ ...hover(), device: POINTER_DEVICE_PEN, action: POINTER_ACTION_CONTACT }); tick(1);
    paper.clearPointerState(); tick(2);
    expect(paper.isStrokeActive).toBe(true);
    expect(renderer.beginFrame.mock.calls.at(-1)[3].action).toBe(0);
  });
});

test.each(['release', 'adopt'])('替换期间被消费的 RAF 在 %s 后恢复最新快照', (mode) => {
  withPaper(({ paper, renderer, layers, pending, tick }) => {
    const replacement = paper._beginReplacement(() => {});
    paper.setPointerState(hover(51)); tick(1);
    expect(renderer.beginFrame).not.toHaveBeenCalled();
    expect(pending.size).toBe(0);
    paper.setPointerState(hover(52)); tick(2);
    if (mode === 'release') paper._finishReplacement(replacement);
    else {
      const next = LayerManager.fromEntries(() => {}, [{ id: 'new', layer: layers[1] }]);
      paper._adoptLayerManager(next, replacement);
    }
    expect(pending.size).toBe(1); tick(3);
    expect(renderer.beginFrame.mock.calls.at(-1)[3]).toEqual(hover(52));
    expect(pending.size).toBe(0);
  });
});

test.each(['begin', 'rebuild', 'incomplete', 'submit'])('Pointer 帧 %s 失败保留失效但不启动循环重试', (failure) => {
  withPaper(({ paper, renderer, layers, pending, tick }) => {
    const frame = vi.fn(); const error = vi.fn();
    paper.addEventListener('frame', frame); paper.addEventListener('rendererror', error);
    paper.setPointerState(hover());
    if (failure === 'begin') renderer.beginFrame.mockImplementationOnce(() => { throw new Error('begin failed'); });
    if (failure === 'rebuild') layers[1]._renderFullRebuild.mockImplementationOnce(() => { throw new Error('rebuild failed'); });
    if (failure === 'incomplete') layers[1].succeeds = false;
    if (failure === 'submit') renderer.endFrame.mockImplementationOnce(() => { throw new Error('submit failed'); });
    if (failure === 'incomplete') tick(1);
    else expect(() => tick(1)).toThrow(`${failure} failed`);
    expect(frame).not.toHaveBeenCalled(); expect(error).toHaveBeenCalledOnce();
    expect(paper._compositor.getOutput()).toBeNull();
    expect(paper._compositor.getDiagnostics().pointerDirtyFrom).toBe(1);
    expect(pending.size).toBe(0);
    paper.setPointerState(hover());
    expect(pending.size).toBe(0);
    layers[1].succeeds = true;
    paper.requestRender(); tick(2);
    expect(frame).toHaveBeenCalledOnce();
    expect(renderer.beginFrame.mock.calls.at(-1)[3]).toEqual(hover());
    expect(paper._compositor.getDiagnostics().pointerDirtyFrom).toBeNull();
    expect(pending.size).toBe(0);
  });
});

test('Pointer 与内容失效取更早起点，重排或删除不复用陈旧前缀', () => {
  withPaper(({ paper, layers, pending, tick, resetCalls }) => {
    paper.setPointerState(hover());
    paper._compositor.invalidateFrom(0); tick(1);
    expect(layers[0]._renderFullRebuild).toHaveBeenCalledOnce();
    resetCalls();
    paper.setPointerState(hover(20));
    paper.layers.move(paper.layers.items[1], 0); tick(2);
    expect(layers[1]._renderFullRebuild.mock.calls[0][0]).toEqual({ base: true });
    resetCalls();
    paper.setPointerState(hover(21));
    paper.layers.remove(paper.layers.items[0]); tick(3); resetCalls();
    paper.setPointerState(hover(22));
    expect(pending.size).toBe(0);
  });
});

test('已有 continuous Shader 的帧链保留，Pointer 不增加动态图层数', () => {
  withPaper(({ paper, pending, tick }) => {
    paper.animation.setFrameRate(15); tick(1);
    expect(paper._compositor.animatedLayerCount).toBe(1);
    const source = paper._continuousRenderSource;
    paper.setPointerState(hover()); tick(2);
    expect(paper._compositor.animatedLayerCount).toBe(1);
    expect(paper._continuousRenderSource).toBe(source);
    expect(pending.size).toBe(1);
    paper.animation.pause(); tick(3);
    paper.setPointerState(hover(30)); tick(4);
    expect(pending.size).toBe(0);
  }, [config(false, true), config(true)]);
});

test('销毁后拒绝输入且不再请求 RAF', () => {
  withPaper(({ paper, pending }) => {
    paper.destroy();
    expect(() => paper.setPointerState(hover())).toThrow('destroyed');
    expect(() => paper.clearPointerState()).toThrow('destroyed');
    expect(pending.size).toBe(0);
  });
});

test('工具随快照失效：重发的快照驱动指针依赖的图层重建', () => {
  withPaper(({ paper, renderer, layers, pending, tick }) => {
    paper.setPointerState({ ...hover(), toolType: TOOL_ERASER, toolSize: 0.003 });
    expect(pending.size).toBe(1);
    tick(2);
    expect(renderer.beginFrame).toHaveBeenCalledTimes(1);
    expect(renderer.beginFrame.mock.calls[0][3]).toEqual({
      x: 12, y: 24, device: POINTER_DEVICE_MOUSE, action: POINTER_ACTION_HOVER,
      toolType: TOOL_ERASER, toolSize: Math.fround(0.003),
    });
    // Only the pointer-dependent suffix re-renders.
    expect(layers[0]._renderFullRebuild).not.toHaveBeenCalled();
    expect(layers[1]._renderFullRebuild).toHaveBeenCalledTimes(1);
    expect(paper._compositor.getDiagnostics().pointerDirtyFrom).toBeNull();
  }, [config(), config(true)]);
});

test('没有指针依赖时不因快照排帧，重复发布同一快照也不排帧', () => {
  withPaper(({ paper, renderer, pending }) => {
    paper.setPointerState(hover());
    expect(pending.size).toBe(0);
    expect(renderer.beginFrame).not.toHaveBeenCalled();
  }, [config(), config()]);
  withPaper(({ paper, pending }) => {
    paper.setPointerState(hover());
    expect(pending.size).toBe(1);
    paper.setPointerState(hover());
    expect(pending.size).toBe(1);
  }, [config(), config(true)]);
});

test('快照里的工具把「没有工具」归一为没有宽度，并拒绝非法输入', () => {
  withPaper(({ paper }) => {
    paper.setPointerState({ ...hover(), toolType: TOOL_NONE, toolSize: 0.5 });
    expect(paper._pointerState.toolType).toBe(TOOL_NONE);
    expect(paper._pointerState.toolSize).toBe(0);
    expect(() => paper.setPointerState({ ...hover(), toolType: 1, toolSize: Number.NaN }))
      .toThrow('Tool size must be a finite non-negative f32 value');
    expect(() => paper.setPointerState({ ...hover(), toolType: 1, toolSize: -1 }))
      .toThrow('Tool size must be a finite non-negative f32 value');
    expect(() => paper.setPointerState({ ...hover(), toolType: 1.5, toolSize: 0.002 }))
      .toThrow('Pointer device, action and tool type must be u32 integers');
  }, [config()]);
});

test('清除快照后不保留工具', () => {
  withPaper(({ paper }) => {
    paper.setPointerState({ ...hover(), toolType: TOOL_ERASER, toolSize: 0.003 });
    paper.clearPointerState();
    expect(paper._pointerState).toEqual({
      x: 12, y: 24, device: POINTER_DEVICE_MOUSE, action: 0,
      toolType: TOOL_NONE, toolSize: 0,
    });
  }, [config()]);
});
