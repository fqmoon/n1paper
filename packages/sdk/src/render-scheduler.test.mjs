// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { RenderFrameReason, RenderScheduler } from './render-scheduler.ts';

function createDriver(render) {
  let nextHandle = 1;
  const callbacks = new Map();
  const requestAnimationFrame = vi.fn((callback) => {
    const handle = nextHandle++;
    callbacks.set(handle, callback);
    return handle;
  });
  const cancelAnimationFrame = vi.fn((handle) => {
    callbacks.delete(handle);
  });
  const scheduler = new RenderScheduler(render, { requestAnimationFrame, cancelAnimationFrame });
  return { scheduler, callbacks, requestAnimationFrame, cancelAnimationFrame };
}

function runFrame(driver, handle, timestamp) {
  const callback = driver.callbacks.get(handle);
  expect(callback).toBeDefined();
  driver.callbacks.delete(handle);
  callback(timestamp);
}

/** Runs the pending callback at the given timestamp. */
function step(driver, timestamp) {
  const handle = Math.min(...driver.callbacks.keys());
  runFrame(driver, handle, timestamp);
}

test('RenderScheduler 合并多个普通请求并在一帧后停止', () => {
  const render = vi.fn();
  const driver = createDriver(render);

  driver.scheduler.requestFrame();
  driver.scheduler.requestFrame();
  driver.scheduler.requestFrame();

  expect(driver.requestAnimationFrame).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(true);

  const callback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  callback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(render).toHaveBeenCalledWith(16, RenderFrameReason.Ordinary);
  expect(driver.scheduler.hasPendingFrame).toBe(false);
});

test('RenderScheduler 在 render callback 中的新请求排到下一帧', () => {
  let scheduler;
  const render = vi.fn(() => scheduler.requestFrame());
  const driver = createDriver(render);
  scheduler = driver.scheduler;

  scheduler.requestFrame();
  const firstCallback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  firstCallback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(driver.requestAnimationFrame).toHaveBeenCalledTimes(2);
  expect(scheduler.hasPendingFrame).toBe(true);
});

test('RenderScheduler stop 后取消并失效已有 RAF callback', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.requestFrame();
  const callback = driver.callbacks.get(1);

  driver.scheduler.stop();
  driver.scheduler.stop();
  callback(16);
  driver.scheduler.requestFrame();

  expect(driver.cancelAnimationFrame).toHaveBeenCalledOnce();
  expect(render).not.toHaveBeenCalled();
  expect(driver.requestAnimationFrame).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
  expect(driver.scheduler.stopped).toBe(true);
});

test('RenderScheduler continuous source 在每次 RAF 后继续调度', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource();

  expect(source.active).toBe(true);
  expect(driver.requestAnimationFrame).toHaveBeenCalledOnce();

  const firstCallback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  firstCallback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(render).toHaveBeenCalledWith(16, RenderFrameReason.Continuous);
  expect(driver.requestAnimationFrame).toHaveBeenCalledTimes(2);
  expect(driver.scheduler.hasPendingFrame).toBe(true);

  source.release();
  expect(source.active).toBe(false);
  expect(driver.cancelAnimationFrame).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
});

test('RenderScheduler 多个 continuous source 独立释放', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const first = driver.scheduler.createContinuousSource({ frameRate: 15 });
  const second = driver.scheduler.createContinuousSource({ frameRate: 60 });

  expect(first.frameRate).toBe(15);
  expect(second.frameRate).toBe(60);
  first.release();

  const callback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  callback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(driver.requestAnimationFrame).toHaveBeenCalledTimes(2);
  expect(driver.scheduler.hasPendingFrame).toBe(true);

  second.release();
  expect(driver.cancelAnimationFrame).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
});

test('RenderScheduler continuous source 与普通请求同帧只 render 一次', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource();
  driver.scheduler.requestFrame();

  expect(driver.requestAnimationFrame).toHaveBeenCalledOnce();
  const callback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  callback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(render).toHaveBeenCalledWith(16, RenderFrameReason.Ordinary | RenderFrameReason.Continuous);
  expect(driver.requestAnimationFrame).toHaveBeenCalledTimes(2);
  source.release();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
});

test('RenderScheduler continuous source 释放后保留普通请求', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource();
  driver.scheduler.requestFrame();
  source.release();

  expect(driver.scheduler.hasPendingFrame).toBe(true);
  const callback = driver.callbacks.get(1);
  driver.callbacks.delete(1);
  callback(16);

  expect(render).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
});

test('RenderScheduler stop 后旧、新 continuous source 都不能恢复调度', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const oldSource = driver.scheduler.createContinuousSource();
  const callback = driver.callbacks.get(1);

  driver.scheduler.stop();
  const newSource = driver.scheduler.createContinuousSource();
  oldSource.release();
  newSource.setFrameRate(30);
  callback(16);

  expect(render).not.toHaveBeenCalled();
  expect(driver.requestAnimationFrame).toHaveBeenCalledOnce();
  expect(driver.scheduler.hasPendingFrame).toBe(false);
  expect(oldSource.active).toBe(false);
  expect(newSource.active).toBe(false);
});

test('RenderScheduler 15 FPS continuous source 跳过未到时间的 RAF', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 15 });

  runFrame(driver, 1, 0);
  runFrame(driver, 2, 16);
  runFrame(driver, 3, 32);
  runFrame(driver, 4, 48);
  runFrame(driver, 5, 67);

  expect(render).toHaveBeenCalledTimes(2);
  expect(render).toHaveBeenNthCalledWith(1, 0, RenderFrameReason.Continuous);
  expect(render).toHaveBeenNthCalledWith(2, 67, RenderFrameReason.Continuous);
});

test('RenderScheduler 30 FPS 在带抖动的时间戳下保持均匀间隔', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  // Two-callback deltas dip below 33.33 ms; the old elapsed-time threshold
  // pushed those frames out to 50 ms and alternated 33 / 50.
  const timestamps = [0, 16.6, 33.2, 49.9, 66.5, 83.2, 99.8, 116.5, 133.1, 149.8, 166.4];
  for (const timestamp of timestamps) step(driver, timestamp);

  const rendered = render.mock.calls.map(([timestamp]) => timestamp);
  expect(rendered).toEqual([0, 33.2, 66.5, 99.8, 133.1, 166.4]);
  for (let index = 1; index < rendered.length; index += 1) {
    const gap = rendered[index] - rendered[index - 1];
    expect(gap).toBeGreaterThan(32);
    expect(gap).toBeLessThan(35);
  }
});

test('RenderScheduler 长时间运行不出现累积漂移', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  for (let index = 0; index < 600; index += 1) step(driver, index * 16.6667);

  const rendered = render.mock.calls.map(([timestamp]) => timestamp);
  expect(rendered).toHaveLength(300);
  for (let index = 1; index < rendered.length; index += 1) {
    const gap = rendered[index] - rendered[index - 1];
    expect(gap).toBeGreaterThan(33);
    expect(gap).toBeLessThan(34);
  }
});

test('RenderScheduler frameRate=0 在每个 RAF 都允许 continuous render', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 0 });

  runFrame(driver, 1, 0);
  runFrame(driver, 2, 1);
  runFrame(driver, 3, 2);

  expect(render).toHaveBeenCalledTimes(3);
});

test('RenderScheduler 多个 source 按最高 continuous FPS 调度', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 15 });
  driver.scheduler.createContinuousSource({ frameRate: 60 });

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.4);

  expect(render).toHaveBeenCalledTimes(3);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 16.6, 33.4]);
});

test('RenderScheduler 普通请求绕过 FPS gating 但不改写下一次连续出帧时刻', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  expect(render).toHaveBeenCalledTimes(1);

  // An ordinary request between two planned frames renders immediately and
  // leaves the continuous schedule where it was.
  driver.scheduler.requestFrame();
  step(driver, 25);
  expect(render).toHaveBeenLastCalledWith(25, RenderFrameReason.Ordinary);

  step(driver, 33.4);
  expect(render).toHaveBeenLastCalledWith(33.4, RenderFrameReason.Continuous);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 25, 33.4]);
});

test('RenderScheduler 长停顿后丢拍不连续补帧且保持相位', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.3);
  step(driver, 200);
  step(driver, 216.6);
  step(driver, 233.3);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 33.3, 200, 233.3]);
});

test('RenderScheduler 刷新率切换后节拍仍落在同一目标时间网格上', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  // 60 Hz callbacks.
  for (let index = 0; index < 6; index += 1) step(driver, index * 16.6667);
  // Display switches to 120 Hz mid-run: the grid does not move, only the
  // callbacks sampling it get denser.
  for (const timestamp of [100.0, 108.3333, 116.6667, 125.0, 133.3333, 141.6667, 150.0]) {
    step(driver, timestamp);
  }

  const rendered = render.mock.calls.map(([timestamp]) => timestamp);
  expect(rendered).toEqual([0, 33.3334, 66.6668, 100.0, 133.3333]);
  for (let index = 1; index < rendered.length; index += 1) {
    const gap = rendered[index] - rendered[index - 1];
    expect(gap).toBeGreaterThan(33.3);
    expect(gap).toBeLessThan(33.4);
  }
});

test('RenderScheduler 持续源释放重建后首帧立即出帧并重新起算时间表', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const first = driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.4);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 33.4]);

  // Page hidden: the Paper releases its continuous source. Page visible again:
  // a new source starts with a fresh schedule.
  first.release();
  driver.scheduler.createContinuousSource({ frameRate: 30 });
  step(driver, 500);
  step(driver, 516.6);
  step(driver, 533.4);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 33.4, 500, 533.4]);
});

test('RenderScheduler 正帧率下普通请求与到期帧同回调合并只推进一个周期', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  driver.scheduler.requestFrame();
  step(driver, 33.4);
  step(driver, 49.9);
  step(driver, 66.5);

  expect(render.mock.calls).toEqual([
    [0, RenderFrameReason.Continuous],
    [33.4, RenderFrameReason.Ordinary | RenderFrameReason.Continuous],
    [66.5, RenderFrameReason.Continuous],
  ]);
});

test('RenderScheduler 显示档往返后退出时重新锚定时间表', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  source.setFrameRate(0);
  step(driver, 33.4);
  step(driver, 50.0);
  source.setFrameRate(30);
  step(driver, 66.7);
  step(driver, 83.4);
  step(driver, 100.1);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 33.4, 50.0, 66.7, 100.1]);
});

test('RenderScheduler 多持续源有效帧率变化后重锚时间表', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const high = driver.scheduler.createContinuousSource({ frameRate: 60 });
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  high.release();
  step(driver, 33.4);
  step(driver, 50.0);
  step(driver, 66.8);
  driver.scheduler.createContinuousSource({ frameRate: 60 });
  step(driver, 83.4);
  step(driver, 100.0);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 16.6, 33.4, 66.8, 83.4, 100.0]);
});

test('RenderScheduler 极大帧率不会卡死推进', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 1e20 });

  step(driver, 16.6);
  step(driver, 33.4);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([16.6, 33.4]);
});

test('RenderScheduler setFrameRate 改变速率后下一次回调立即重新锚定', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource({ frameRate: 15 });

  step(driver, 0);
  step(driver, 16);
  step(driver, 33);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0]);

  source.setFrameRate(30);
  step(driver, 48);
  step(driver, 64.7);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 48]);

  step(driver, 81.3);
  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 48, 81.3]);
});

test('RenderScheduler 任一持续源为显示档时整组按每个回调出帧', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });
  driver.scheduler.createContinuousSource({ frameRate: 0 });

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.4);
  step(driver, 49.9);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 16.6, 33.4, 49.9]);
});

test('RenderScheduler 回调时间戳回退时不补帧并保持原时间表', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 30 });

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.4);
  // The clock jumps backwards: no frame is due and the schedule is unchanged.
  step(driver, 12.0);
  step(driver, 66.6);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 33.4, 66.6]);
});

test('RenderScheduler 渲染回调内释放持续源后不写回过期时间表', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource({ frameRate: 30 });
  render.mockImplementationOnce(() => source.release());

  step(driver, 0);
  expect(render).toHaveBeenCalledTimes(1);
  expect(driver.scheduler.hasPendingFrame).toBe(false);

  driver.scheduler.createContinuousSource({ frameRate: 30 });
  step(driver, 500);
  step(driver, 516.6);
  step(driver, 533.4);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 500, 533.4]);
});

test('RenderScheduler 渲染回调内改变帧率时下一次回调按新速率重锚', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource({ frameRate: 15 });
  render.mockImplementationOnce(() => source.setFrameRate(30));

  step(driver, 0);
  step(driver, 16.6);
  step(driver, 33.4);
  step(driver, 50.0);

  expect(render.mock.calls.map(([timestamp]) => timestamp)).toEqual([0, 16.6, 50.0]);
});

test('RenderScheduler 拒绝无效的 continuous source frameRate', () => {
  const driver = createDriver(vi.fn());

  expect(() => driver.scheduler.createContinuousSource({ frameRate: -1 })).toThrow(RangeError);
  expect(() => driver.scheduler.createContinuousSource({ frameRate: Number.NaN })).toThrow(RangeError);
  expect(() => driver.scheduler.createContinuousSource({ frameRate: Infinity })).toThrow(RangeError);

  const source = driver.scheduler.createContinuousSource({ frameRate: 15 });
  expect(() => source.setFrameRate(-1)).toThrow(RangeError);
  expect(source.frameRate).toBe(15);
});
