// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

vi.mock('#n1paper-core', () => ({ default: vi.fn() }));
vi.mock('./layer.ts', () => ({ Layer: class {} }));

import { LayerManager } from './layer-manager.ts';
import { N1Paper } from './n1paper.ts';

const parameters = (duration = Math.fround(0.3), continuous = false) => Object.freeze({
  n1_animation_continuous: continuous, n1_animation_layer_switch_time: duration, n1_animation_pointer: false,
  n1_persist_pixel: null, n1_persist_memory: null, n1_persist_random_access: false,
});

test('上层切换保留已稳定低层采样，最终稳定帧后释放 RAF', () => {
  scheduledPaper(({ paper, layers, activate, tick, pending }) => {
    activate(1); tick(1); tick(450);
    expect(pending.size).toBe(0);
    const prefixCalls = layers[0]._renderFullRebuild.mock.calls.length;
    activate(2, 500);
    expect(paper._compositor.contentDirtyFrom).toBe(1);
    expect(paper._compositor.animationDirtyFrom).toBe(1);
    tick(500); tick(950);
    expect(layers[0]._renderFullRebuild).toHaveBeenCalledTimes(prefixCalls);
    expect(layers[1]._renderFullRebuild.mock.calls.at(-1)[3]).toBe(false);
    expect(layers[2]._renderFullRebuild.mock.calls.at(-1)[3]).toBe(true);
    expect(pending.size).toBe(0);
  }, [parameters(), parameters(), parameters()]);
});

test('低层未结束过渡仍拉低上层切换起点，continuous 需求继续保留', () => {
  scheduledPaper(({ paper, layers, activate, tick, pending }) => {
    activate(1); tick(1);
    activate(2, 100);
    expect(paper._compositor.contentDirtyFrom).toBe(1);
    expect(paper._compositor.animationDirtyFrom).toBe(0);
    tick(100); tick(450);
    expect(paper._compositor.animationDirtyFrom).toBe(0);
    tick(1200);
    expect(paper._compositor.animationDirtyFrom).toBe(2);
    expect(pending.size).toBe(1);
    paper.layers.items[2].setEnabled(false);
    tick(1300);
    expect(pending.size).toBe(0);
    expect(layers[0]._renderFullRebuild).toHaveBeenCalled();
  }, [parameters(1), parameters(), parameters(0, true)]);
});

/** Run the actual Paper/scheduler chain with deterministic Unix time and RAF delivery. */
function scheduledPaper(run, configs = [parameters(), parameters()], fps = 15) {
  let nowMs = 1000;
  let hidden = false;
  let nextHandle = 0;
  const pending = new Map();
  const now = vi.spyOn(Date, 'now').mockImplementation(() => nowMs);
  const visibility = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    pending.set(++nextHandle, callback);
    return nextHandle;
  });
  const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => pending.delete(id));
  const renderer = {
    canvas: { width: 64, height: 64 },
    beginFrame: vi.fn(), endFrame: vi.fn(), clearCanvasTransparent: vi.fn(),
    getBaseTexture: () => ({ base: true }), destroy() {},
  };
  const layers = configs.map((config, index) => ({
    persistTex: { index }, config, succeeds: true,
    _getShaderParameters() { return this.config; },
    _renderFullRebuild: vi.fn(function () { return this.succeeds; }),
    _resetPersist: vi.fn(), _advancePersist: vi.fn(), _handlePersistFailure: vi.fn(),
    getBrush: () => ({ baseWidth: 0.01 }), destroy() {},
  }));
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = renderer;
  paper.wasmModule = {};
  paper._layerManager = LayerManager.fromEntries(() => {}, layers.map((layer, index) => ({ id: `layer-${index}`, layer })));
  paper._createPaperLayers();
  const tick = (time) => {
    nowMs = 1000 + time;
    expect(pending.size).toBe(1);
    const [id, callback] = pending.entries().next().value;
    pending.delete(id);
    callback(time);
  };
  const at = (time) => { nowMs = 1000 + time; };
  const activate = (index, time = 1) => {
    at(time);
    paper.layers.activate(paper.layers.items[index]);
  };
  const setHidden = (value, time) => {
    at(time);
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  try {
    paper.animation.setFrameRate(fps);
    paper.requestRender();
    tick(0);
    renderer.beginFrame.mockClear();
    renderer.endFrame.mockClear();
    layers.forEach((layer) => layer._renderFullRebuild.mockClear());
    run({ paper, layers, renderer, tick, at, activate, pending, setHidden });
  } finally {
    paper.destroy();
    now.mockRestore(); visibility.mockRestore(); raf.mockRestore(); cancel.mockRestore();
  }
}

test('15 FPS 切层到期仍提交最终帧，随后 RAF 队列为空且动画时钟冻结', () => {
  scheduledPaper(({ paper, renderer, tick, activate, pending, at }) => {
    expect(pending.size).toBe(0);
    activate(1);
    tick(1);
    for (const time of [68, 135, 202, 269]) tick(time);
    expect(pending.size).toBe(1);
    expect(paper._compositor.hasPendingStableFrame).toBe(true);
    tick(336);
    expect(renderer.endFrame).toHaveBeenCalledTimes(6);
    expect(paper._compositor.getOutput().realTimeUs).toBe(1336000);
    expect(paper._compositor.hasPendingStableFrame).toBe(false);
    expect(paper._continuousRenderSource).toBeNull();
    expect(pending.size).toBe(0);
    expect(paper.animation.getTime()).toBe(335000);
    at(10000);
    expect(paper.animation.getTime()).toBe(335000);
    paper.requestRender();
    tick(10001);
    expect(renderer.endFrame).toHaveBeenCalledTimes(6);
    expect(pending.size).toBe(0);
  });
});

test.each(['incomplete', 'begin', 'rebuild', 'submit'])('到期帧 %s 失败保留需求，下次成功才释放', (failure) => {
  scheduledPaper(({ paper, layers, renderer, activate, tick, pending }) => {
    const frames = vi.fn();
    const errors = vi.fn();
    paper.addEventListener('frame', frames);
    paper.addEventListener('rendererror', errors);
    activate(1); tick(1);
    if (failure === 'incomplete') layers[1].succeeds = false;
    if (failure === 'begin') renderer.beginFrame.mockImplementationOnce(() => { throw new Error('begin failed'); });
    if (failure === 'rebuild') layers[1]._renderFullRebuild.mockImplementationOnce(() => { throw new Error('rebuild failed'); });
    if (failure === 'submit') renderer.endFrame.mockImplementationOnce(() => { throw new Error('submit failed'); });
    if (failure === 'incomplete') tick(336);
    else expect(() => tick(336)).toThrow(`${failure} failed`);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(frames).toHaveBeenCalledTimes(1);
    expect(paper._compositor.getOutput()).toBeNull();
    expect(pending.size).toBe(1);
    layers[1].succeeds = true;
    tick(403);
    expect(frames).toHaveBeenCalledTimes(2);
    expect(pending.size).toBe(0);
  });
});

test.each(['pause', 'zero'])('%s 输出 rate=0 稳定状态，失败自动 ordinary 重试且不创建 Source', (control) => {
  scheduledPaper(({ paper, layers, renderer, activate, tick, pending }) => {
    activate(1); tick(1);
    if (control === 'pause') paper.animation.pause();
    else paper.animation.setFrameRate(0);
    layers[1].succeeds = false;
    tick(2);
    expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(0);
    expect(paper._continuousRenderSource).toBeNull();
    expect(pending.size).toBe(1);
    layers[1].succeeds = true;
    tick(3);
    expect(pending.size).toBe(0);
    expect(paper._compositor.hasPendingStableFrame).toBe(false);
  });
});

test('初始 FPS=0 切层立即稳定，恢复不重放过期事件', () => {
  scheduledPaper(({ paper, renderer, activate, tick, pending, at }) => {
    activate(1); tick(1);
    expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(0);
    expect(pending.size).toBe(0);
    at(500);
    paper.animation.setFrameRate(15);
    tick(500);
    expect(paper._continuousRenderSource).toBeNull();
    expect(pending.size).toBe(0);
  }, undefined, 0);
});

test('暂停后未过期 resume 沿原时间进度播放，不由 setTime 重计真实事件', () => {
  scheduledPaper(({ paper, activate, tick, at, pending }) => {
    activate(1); tick(1);
    paper.animation.pause(); tick(2);
    at(100);
    paper.animation.setTime(42);
    paper.animation.resume(); tick(100);
    expect(paper._layerManager.entries[1].stateChangedAtUs).toBe(1001000);
    expect(pending.size).toBe(1);
    tick(336);
    expect(pending.size).toBe(0);
  });
});

test('隐藏释放连续调度，恢复时对过期事件输出稳定帧', () => {
  scheduledPaper(({ paper, activate, tick, setHidden, pending }) => {
    activate(1); tick(1);
    setHidden(true, 100);
    expect(pending.size).toBe(0);
    setHidden(false, 1000);
    expect(pending.size).toBe(1);
    tick(1000);
    expect(paper._compositor.getOutput().realTimeUs).toBe(2000000);
    expect(pending.size).toBe(0);
  });
});

test('不同 duration 逐步退出重绘范围，稳定前缀保留自身采样时间', () => {
  scheduledPaper(({ paper, layers, activate, tick, pending }) => {
    activate(1); tick(1); tick(150);
    expect(paper._compositor.animationDirtyFrom).toBe(1);
    const lowerCalls = layers[0]._renderFullRebuild.mock.calls.length;
    tick(250);
    expect(layers[0]._renderFullRebuild).toHaveBeenCalledTimes(lowerCalls);
    expect(paper._compositor.animationDirtyFrom).toBe(1);
    tick(450);
    expect(pending.size).toBe(0);
  }, [parameters(0.1), parameters(0.4)]);
});

test('有限需求结束不停止其他 Layer 的 continuous，禁用最后 continuous 才释放', () => {
  scheduledPaper(({ paper, activate, tick, pending }) => {
    activate(1); tick(1); tick(336);
    expect(paper._compositor.hasPendingStableFrame).toBe(false);
    expect(pending.size).toBe(1);
    paper.layers.items[2].setEnabled(false);
    tick(403);
    expect(pending.size).toBe(0);
  }, [parameters(), parameters(), parameters(0, true)]);
});

test('重复激活不改时间戳，快速切换与 frame listener 新事件不会被旧提交清除', () => {
  scheduledPaper(({ paper, activate, tick, pending }) => {
    activate(1); tick(1);
    activate(1, 100);
    expect(paper._layerManager.entries[1].stateChangedAtUs).toBe(1001000);
    tick(100);
    activate(0, 250); tick(250);
    tick(400);
    expect(pending.size).toBe(1);
    const listener = () => {
      paper.removeEventListener('frame', listener);
      activate(1, 600);
    };
    paper.addEventListener('frame', listener);
    tick(600);
    expect(paper._layerManager.entries[1].stateChangedAtUs).toBe(1600000);
    expect(pending.size).toBe(1);
    tick(601); tick(936);
    expect(pending.size).toBe(0);
  });
});

test('上层的新输出不能证明旧前缀在 Material 时长更新后已稳定', () => {
  scheduledPaper(({ paper, layers, activate, tick, at, pending }) => {
    activate(1); tick(1); tick(150);
    // The lower cache was submitted at 150ms; subsequent upper frames reuse it.
    tick(250); tick(450);
    expect(pending.size).toBe(0);
    at(500);
    layers[0].config = parameters(0.2);
    paper._invalidateLayer(layers[0]);
    paper._syncDynamicLayerState();
    paper.requestRender();
    expect(paper._compositor.hasPendingStableFrame).toBe(true);
    tick(500);
    expect(pending.size).toBe(0);
  }, [parameters(0.1), parameters(0.4)]);
});

test('失败的 resumed 中间帧使旧暂停稳定证明失效，到期仍需重新提交', () => {
  scheduledPaper(({ paper, layers, activate, tick, pending }) => {
    activate(1); tick(1);
    paper.animation.pause(); tick(2);
    paper.animation.resume();
    layers[1].succeeds = false;
    tick(100);
    expect(paper._compositor.hasPendingStableFrame).toBe(true);
    tick(400);
    expect(pending.size).toBe(1);
    layers[1].succeeds = true;
    tick(467);
    expect(pending.size).toBe(0);
  });
});

test('极大合法 duration 和时钟回退不会错误完成事件', () => {
  scheduledPaper(({ paper, activate, tick, pending }) => {
    activate(1); tick(1); tick(1000000);
    expect(pending.size).toBe(1);
    paper.requestRender();
    tick(-10);
    expect(paper._compositor.hasPendingStableFrame).toBe(true);
    paper.animation.pause(); tick(11);
    expect(pending.size).toBe(0);
  }, [parameters(Math.fround(3e38)), parameters(Math.fround(3e38))]);
});

test('Infinity 使用 display-rate；删除/全禁用 Layer 后无遗留需求', () => {
  scheduledPaper(({ paper, activate, tick, pending, renderer }) => {
    activate(1); tick(1);
    expect(paper._continuousRenderSource.frameRate).toBe(0);
    expect(renderer.beginFrame.mock.calls.at(-1)[2]).toBe(-1);
    paper.layers.items.forEach((layer) => layer.setEnabled(false));
    tick(2);
    expect(renderer.clearCanvasTransparent).toHaveBeenCalledOnce();
    expect(paper._compositor.getOutput().texture).toBeNull();
    expect(pending.size).toBe(0);
  }, undefined, Infinity);
});

test('最终帧失败后新切层/Material 提交保留最新需求和配置', () => {
  scheduledPaper(({ paper, layers, activate, tick, pending, at }) => {
    activate(1); tick(1);
    layers[1].succeeds = false;
    tick(336);
    activate(0, 400);
    layers[0].config = parameters(0.5);
    paper._invalidateLayer(layers[0]);
    paper._syncDynamicLayerState();
    layers[1].succeeds = true;
    tick(400);
    tick(750);
    expect(pending.size).toBe(1);
    expect(paper._compositor.animationDirtyFrom).toBe(0);
    tick(950);
    expect(pending.size).toBe(0);
    // A subsequent continuous declaration must immediately restore playback.
    at(1000);
    layers[1].config = parameters(0, true);
    paper._invalidateLayer(layers[1]);
    paper._syncDynamicLayerState();
    paper.requestRender();
    tick(1000);
    expect(pending.size).toBe(1);
  });
});

test('移除 active Layer 更新剩余事件，重排后索引证明不能复用', () => {
  scheduledPaper(({ paper, activate, tick, pending, at }) => {
    activate(2); tick(1);
    at(100);
    paper.layers.remove(paper.layers.items[2]);
    tick(100);
    expect(pending.size).toBe(1);
    at(200);
    paper.layers.move(paper.layers.items[0], 1);
    tick(200);
    expect(paper._compositor.animationDirtyFrom).toBe(0);
    tick(450);
    expect(pending.size).toBe(0);
  }, [parameters(), parameters(), parameters()]);
});

test('失败 replacement 暂停调度，结束后为旧 manager 重新输出过期稳定状态', () => {
  scheduledPaper(({ paper, activate, tick, pending, at }) => {
    activate(1); tick(1);
    const release = vi.fn();
    const replacement = paper._beginReplacement(release);
    expect(pending.size).toBe(0);
    at(1000);
    paper._finishReplacement(replacement);
    expect(release).toHaveBeenCalledOnce();
    expect(pending.size).toBe(1);
    tick(1000);
    expect(pending.size).toBe(0);
  });
});

test.each(['destroy', 'deviceLost'])('稳定帧失败后 %s 取消全部重试和 Source', (stop) => {
  scheduledPaper(({ paper, layers, activate, tick, pending }) => {
    activate(1); tick(1);
    layers[1].succeeds = false;
    tick(336);
    expect(pending.size).toBe(1);
    if (stop === 'destroy') paper.destroy();
    else paper._handleDeviceLost({ reason: 'unknown', message: 'test loss' });
    expect(pending.size).toBe(0);
    expect(paper._continuousRenderSource).toBeNull();
    expect(paper._compositor.getOutput()).toBeNull();
  });
});

test('生产日志只记录调度状态变化与稳定提交，重复激活和普通动画帧不刷屏', () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    scheduledPaper(({ paper, activate, tick, at }) => {
      activate(1); tick(1);
      const started = info.mock.calls.filter(([event]) => event === '[n1paper] animation.source_started');
      expect(started).toHaveLength(1);
      expect(started[0][1]).toMatchObject({
        paperId: expect.any(Number), frameRate: 15, sourceActive: true,
        activeLayerId: 'layer-1', activeLayerIndex: 1, pendingStableFrame: true,
        dynamicLayerCount: 2, realTimeUs: 1001000,
      });
      const switched = info.mock.calls.filter(([event]) => event === '[n1paper] animation.layer_switched');
      expect(switched).toHaveLength(1);
      expect(switched[0][1]).toMatchObject({ previousLayerId: 'layer-0', stateChangedAtUs: 1001000, durationSeconds: Math.fround(0.3) });
      const count = info.mock.calls.length;
      activate(1, 50); tick(50); tick(117); tick(184); tick(251);
      expect(info).toHaveBeenCalledTimes(count);
      tick(336);
      expect(info.mock.calls.filter(([event]) => event === '[n1paper] animation.stable_frame_submitted')).toHaveLength(1);
      expect(info.mock.calls.find(([event]) => event === '[n1paper] animation.source_stopped')[1]).toMatchObject({
        reason: 'no_demand', sourceActive: false, pendingStableFrame: false, realTimeUs: 1336000,
      });
      const stoppedCount = info.mock.calls.length;
      at(1000); paper.requestRender(); tick(1000);
      expect(info).toHaveBeenCalledTimes(stoppedCount);
    });
  } finally { info.mockRestore(); }
});

test('持续失败仅在第 1/2/4/8 次警告，成功后汇总恢复并重置计数', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    scheduledPaper(({ paper, layers, activate, tick }) => {
      activate(1); tick(1);
      layers[1].succeeds = false;
      for (let attempt = 0; attempt < 10; attempt += 1) tick(336 + attempt * 67);
      expect(warn.mock.calls.map(([, record]) => record.failures)).toEqual([1, 2, 4, 8]);
      expect(warn.mock.calls[0][1]).toMatchObject({ failure: 'incomplete', retry: 'continuous', pendingStableFrame: true });
      layers[1].succeeds = true;
      tick(1006);
      expect(info.mock.calls.find(([event]) => event === '[n1paper] animation.render_recovered')[1].failures).toBe(10);
      expect(paper._renderFailureCount).toBe(0);
      activate(0, 1100);
      layers[0].succeeds = false;
      tick(1100);
      expect(warn.mock.calls.at(-1)[1].failures).toBe(1);
    });
  } finally { warn.mockRestore(); info.mockRestore(); }
});

test('静止重试日志与暂停原因正确，Error 消息限长且不传递原始对象', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    scheduledPaper(({ paper, renderer, activate, tick }) => {
      activate(1); tick(1);
      paper.animation.pause();
      expect(info.mock.calls.find(([event]) => event === '[n1paper] animation.source_stopped')[1]).toMatchObject({ reason: 'paused', paused: true });
      const error = new Error('x'.repeat(1000));
      renderer.endFrame.mockImplementationOnce(() => { throw error; });
      expect(() => tick(2)).toThrow(error);
      const [, record] = warn.mock.calls.at(-1);
      expect(record).toMatchObject({ failure: 'exception', errorName: 'Error', retry: 'ordinary', pendingStableFrame: true });
      expect(record.errorMessage).toHaveLength(256);
      expect(Object.values(record).every((value) => value === null || ['string', 'number', 'boolean'].includes(typeof value))).toBe(true);
      tick(3);
    });
  } finally { warn.mockRestore(); info.mockRestore(); }
});

test('console 收集器抛错不改变最终帧成功或失败重试行为', () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => { throw new Error('collector failed'); });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => { throw new Error('collector failed'); });
  try {
    scheduledPaper(({ activate, tick, layers, pending }) => {
      activate(1); tick(1);
      layers[1].succeeds = false;
      expect(() => tick(336)).not.toThrow();
      expect(pending.size).toBe(1);
      layers[1].succeeds = true;
      expect(() => tick(403)).not.toThrow();
      expect(pending.size).toBe(0);
    });
  } finally { info.mockRestore(); warn.mockRestore(); }
});
