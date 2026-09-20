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

  runFrame(driver, 1, 0);
  runFrame(driver, 2, 16);
  runFrame(driver, 3, 17);

  expect(render).toHaveBeenCalledTimes(2);
  expect(render).toHaveBeenNthCalledWith(2, 17, RenderFrameReason.Continuous);
});

test('RenderScheduler 普通请求绕过 FPS gating 并重置 continuous 时钟', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  driver.scheduler.createContinuousSource({ frameRate: 15 });

  runFrame(driver, 1, 0);
  runFrame(driver, 2, 32);
  expect(render).toHaveBeenCalledTimes(1);

  driver.scheduler.requestFrame();
  runFrame(driver, 3, 48);
  expect(render).toHaveBeenCalledTimes(2);
  expect(render).toHaveBeenNthCalledWith(2, 48, RenderFrameReason.Ordinary);

  runFrame(driver, 4, 99);
  expect(render).toHaveBeenCalledTimes(2);
  runFrame(driver, 5, 115);
  expect(render).toHaveBeenCalledTimes(3);
});

test('RenderScheduler setFrameRate 在后续 RAF 立即采用新限制', () => {
  const render = vi.fn();
  const driver = createDriver(render);
  const source = driver.scheduler.createContinuousSource({ frameRate: 15 });

  runFrame(driver, 1, 0);
  runFrame(driver, 2, 16);
  expect(render).toHaveBeenCalledTimes(1);

  source.setFrameRate(60);
  runFrame(driver, 3, 32);
  expect(render).toHaveBeenCalledTimes(2);

  source.setFrameRate(15);
  runFrame(driver, 4, 48);
  expect(render).toHaveBeenCalledTimes(2);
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
