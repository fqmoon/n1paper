// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { formatDiagnostics, readDiagnosticsEnvironment } from './format';
import { DiagnosticsRecorder, POINTER_EVENT_MOVE, POINTER_EVENT_UP } from './recorder';

const environment = {
  appVersion: '0.26.0',
  sdkVersion: '0.27.0',
  userAgent: 'TestAgent/1.0',
  language: 'zh-CN',
  viewportWidth: 800,
  viewportHeight: 1280,
  devicePixelRatio: 2,
  pageHidden: false,
  canvases: [{ index: 0, cssWidth: 640, cssHeight: 480, width: 1280, height: 960 }],
};

function createRecorder() {
  let now = 0;
  const recorder = new DiagnosticsRecorder({ clock: () => now });
  const advance = (ms) => { now += ms; };
  return { recorder, advance };
}

test('formats the header, environment and both sample tables', () => {
  const { recorder, advance } = createRecorder();
  advance(1000);
  recorder.recordConsole('warn', 'shader warning');
  advance(500);
  recorder.recordPointerEvent(POINTER_EVENT_MOVE, 3, 2, 0, 120.5, 240.25, true);
  advance(10);
  recorder.recordPointerPublish(3, 2, 1, 120.5, 240.25, 241, 480.5, 2, [3, 5, -1], 2, 0.003);

  const text = formatDiagnostics(recorder.snapshot(), environment, new Date('2026-01-02T03:04:05.000Z'));

  expect(text).toContain('n1paper 诊断记录');
  expect(text).toContain('2026-01-02T03:04:05.000Z');
  expect(text).toContain('应用版本: 0.26.0');
  expect(text).toContain('SDK 版本: 0.27.0');
  expect(text).toContain('用户代理: TestAgent/1.0');
  expect(text).toContain('视口: 800×1280 CSS px @ dpr 2');
  expect(text).toContain('画布 #0: 640×480 CSS px / 1280×960 后备像素');
  expect(text).toContain('[+1.000s] [warn] shader warning');
  expect(text).toContain('move');
  expect(text).toContain('2[3,5]');
  expect(text).toContain('eraser');
  expect(text).toContain('0.0030');
  expect(text).toContain('动作');
  expect(text).toContain('单条采样写入平均耗时');
  expect(text.endsWith('\n')).toBe(true);
});

test('marks a publication that cleared the pointer instead of inventing a position', () => {
  const { recorder } = createRecorder();
  recorder.recordPointerEvent(POINTER_EVENT_UP, 7, 2, 0, 10, 20, true);
  recorder.recordPointerPublish(-1, 0, 0, -1, -1, -1, -1, 0, [], 0, 0);

  const text = formatDiagnostics(recorder.snapshot(), environment);
  const publishRow = text.split('\n').find((line) => line.includes('0[]'));
  expect(publishRow).toContain('-1');
});

test('keeps newlines in console text readable inside one entry', () => {
  const { recorder } = createRecorder();
  recorder.recordConsole('error', 'line one\nline two');

  const text = formatDiagnostics(recorder.snapshot(), environment);
  expect(text).toContain('[error] line one\n    line two');
});

test('formats boundary detail with its kind and the recorded clause', () => {
  const { recorder, advance } = createRecorder();
  advance(2000);
  recorder.recordPointerBoundary('enter', 'mouse id=1 btn=0 @10.0,20.0 画布内=是 target=canvas 命中=canvas');

  const text = formatDiagnostics(recorder.snapshot(), environment);

  expect(text).toContain('— 指针边界 —');
  expect(text).toContain('[+2.000s] enter mouse id=1 btn=0 @10.0,20.0');
  expect(text).toContain('target=canvas');
});

test('reads the real page environment', () => {
  const canvas = document.createElement('canvas');
  canvas.width = 40;
  canvas.height = 30;
  document.body.append(canvas);
  try {
    const environmentNow = readDiagnosticsEnvironment('9.9.9', '8.8.8');
    expect(environmentNow.appVersion).toBe('9.9.9');
    expect(environmentNow.sdkVersion).toBe('8.8.8');
    expect(environmentNow.userAgent).toBe(navigator.userAgent);
    expect(environmentNow.canvases.some((info) => info.width === 40 && info.height === 30)).toBe(true);
  } finally {
    canvas.remove();
  }
});
