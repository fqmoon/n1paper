// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * One-way formatting from recorded samples to the text that gets exported.
 * Nothing here runs while recording: the recorder stores numbers, this file
 * turns them into something a person or an agent can read.
 */

import {
  POINTER_EVENT_KIND_NAMES,
  POINTER_MAX_CANDIDATE_IDS,
  type DiagnosticsTables,
} from './recorder';

export interface DiagnosticsCanvasInfo {
  readonly index: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly width: number;
  readonly height: number;
}

export interface DiagnosticsEnvironment {
  /** The App's own version, so a pasted log identifies the host build on its own. */
  readonly appVersion: string;
  /** The SDK version this App was built against; independent of `appVersion`. */
  readonly sdkVersion: string;
  readonly userAgent: string;
  readonly language: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio: number;
  readonly pageHidden: boolean;
  readonly canvases: readonly DiagnosticsCanvasInfo[];
}

const DEVICE_NAMES: Readonly<Record<number, string>> = { 0: 'unknown', 1: 'mouse', 2: 'pen', 3: 'touch' };
const POINTER_ACTION_NAMES: Readonly<Record<number, string>> = {
  0: 'none', 1: 'hover', 2: 'contact', 3: 'view',
};
const TOOL_TYPE_NAMES: Readonly<Record<number, string>> = { 0: 'none', 1: 'brush', 2: 'eraser' };

/** Read the page facts that make a sample table interpretable. Export time only. */
export function readDiagnosticsEnvironment(appVersion: string, sdkVersion: string, doc: Document = document, win: Window = window): DiagnosticsEnvironment {
  const canvases: DiagnosticsCanvasInfo[] = [];
  doc.querySelectorAll('canvas').forEach((canvas, index) => {
    canvases.push({
      index,
      cssWidth: canvas.clientWidth,
      cssHeight: canvas.clientHeight,
      width: canvas.width,
      height: canvas.height,
    });
  });
  return {
    appVersion,
    sdkVersion,
    userAgent: win.navigator.userAgent,
    language: win.navigator.language,
    viewportWidth: win.innerWidth,
    viewportHeight: win.innerHeight,
    devicePixelRatio: win.devicePixelRatio,
    pageHidden: doc.visibilityState === 'hidden',
    canvases,
  };
}

function seconds(elapsedMs: number): string {
  return (elapsedMs / 1000).toFixed(3);
}

function deviceName(device: number): string {
  return DEVICE_NAMES[device] ?? String(device);
}

function actionName(action: number): string {
  return POINTER_ACTION_NAMES[action] ?? String(action);
}

function coordinate(value: number): string {
  return value.toFixed(1);
}

/** Tool sizes are a world-space radius (order 1e-3), so one decimal would hide them. */
function toolSize(value: number): string {
  return value.toFixed(4);
}

function localTimestamp(value: Date): string {
  const part = (number: number) => String(number).padStart(2, '0');
  return `${value.getFullYear()}-${part(value.getMonth() + 1)}-${part(value.getDate())} `
    + `${part(value.getHours())}:${part(value.getMinutes())}:${part(value.getSeconds())}`;
}

function formatEnvironment(environment: DiagnosticsEnvironment): string[] {
  const lines = [
    `应用版本: ${environment.appVersion}`,
    `SDK 版本: ${environment.sdkVersion}`,
    `用户代理: ${environment.userAgent}`,
    `语言: ${environment.language}`,
    `视口: ${environment.viewportWidth}×${environment.viewportHeight} CSS px @ dpr ${environment.devicePixelRatio}`,
    `页面可见性: ${environment.pageHidden ? 'hidden' : 'visible'}`,
  ];
  if (environment.canvases.length === 0) lines.push('画布: 无');
  for (const canvas of environment.canvases) {
    lines.push(`画布 #${canvas.index}: ${canvas.cssWidth}×${canvas.cssHeight} CSS px / ${canvas.width}×${canvas.height} 后备像素`);
  }
  return lines;
}

function formatConsole(tables: DiagnosticsTables): string[] {
  const lines = [
    `控制台: ${tables.consoleEntries.length} 条，丢弃 ${tables.consoleDropped} 条，字符 ${tables.consoleChars}`,
  ];
  for (const entry of tables.consoleEntries) {
    lines.push(`[+${seconds(entry.elapsedMs)}s] [${entry.level}] ${entry.text.replace(/\n/g, '\n    ')}`);
  }
  return lines;
}

function formatEvents(tables: DiagnosticsTables): string[] {
  const lines = [
    `指针事件: ${tables.eventCount} 条，丢弃 ${tables.eventDropped} 条`,
    '  t(s)    类型        id 设备    按键 x        y        在内',
  ];
  const { events, eventStride } = tables;
  for (let offset = 0; offset < events.length; offset += eventStride) {
    const kind = POINTER_EVENT_KIND_NAMES[events[offset + 1]] ?? String(events[offset + 1]);
    lines.push([
      `  ${seconds(events[offset]).padStart(8)}`,
      kind.padEnd(10),
      String(events[offset + 2]).padStart(3),
      deviceName(events[offset + 3]).padEnd(7),
      String(events[offset + 4]).padStart(4),
      coordinate(events[offset + 5]).padStart(8),
      coordinate(events[offset + 6]).padStart(9),
      events[offset + 7] ? ' 是' : ' 否',
    ].join(' '));
  }
  return lines;
}

function formatBoundaries(tables: DiagnosticsTables): string[] {
  const lines = [
    `指针边界: ${tables.boundaries.length} 条，丢弃 ${tables.boundaryDropped} 条`,
  ];
  for (const entry of tables.boundaries) {
    lines.push(`[+${seconds(entry.elapsedMs)}s] ${entry.kind.padEnd(5)} ${entry.detail}`);
  }
  return lines;
}

function formatPublishes(tables: DiagnosticsTables): string[] {
  const lines = [
    `指针发布: ${tables.publishCount} 条，丢弃 ${tables.publishDropped} 条`,
    '  t(s)     id 类别    动作 光标x    光标y    渲染x    渲染y    工具     粗细    候选',
  ];
  const { publishes, publishStride } = tables;
  for (let offset = 0; offset < publishes.length; offset += publishStride) {
    const count = publishes[offset + 8];
    const ids: string[] = [];
    for (let slot = 0; slot < POINTER_MAX_CANDIDATE_IDS && slot < count; slot += 1) {
      ids.push(String(publishes[offset + 9 + slot]));
    }
    if (count > POINTER_MAX_CANDIDATE_IDS) ids.push('…');
    lines.push([
      `  ${seconds(publishes[offset]).padStart(8)}`,
      String(publishes[offset + 1]).padStart(3),
      deviceName(publishes[offset + 2]).padEnd(7),
      actionName(publishes[offset + 3]).padStart(4),
      coordinate(publishes[offset + 4]).padStart(8),
      coordinate(publishes[offset + 5]).padStart(9),
      coordinate(publishes[offset + 6]).padStart(8),
      coordinate(publishes[offset + 7]).padStart(9),
      (TOOL_TYPE_NAMES[publishes[offset + 12]] ?? String(publishes[offset + 12])).padEnd(7),
      toolSize(publishes[offset + 13]).padStart(7),
      ` ${count}[${ids.join(',')}]`,
    ].join(' '));
  }
  return lines;
}

export function formatDiagnostics(
  tables: DiagnosticsTables,
  environment: DiagnosticsEnvironment,
  generatedAt: Date = new Date(),
): string {
  const header = [
    'n1paper 诊断记录',
    `生成时间: ${generatedAt.toISOString()} (本地 ${localTimestamp(generatedAt)})`,
    `记录覆盖: ${seconds(tables.elapsedMs)} s`,
    ...formatEnvironment(environment),
    `单条采样写入平均耗时: ${tables.averageWriteMicroseconds.toFixed(2)} µs`,
  ];
  return [
    ...header,
    '',
    '— 控制台（最早在前）—',
    ...formatConsole(tables),
    '',
    '— 指针事件 —',
    ...formatEvents(tables),
    '',
    '— 指针边界 —',
    ...formatBoundaries(tables),
    '',
    '— 指针发布 —',
    ...formatPublishes(tables),
    '',
  ].join('\n');
}
