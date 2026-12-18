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
    `App version: ${environment.appVersion}`,
    `SDK version: ${environment.sdkVersion}`,
    `User agent: ${environment.userAgent}`,
    `Language: ${environment.language}`,
    `Viewport: ${environment.viewportWidth}×${environment.viewportHeight} CSS px @ dpr ${environment.devicePixelRatio}`,
    `Page visibility: ${environment.pageHidden ? 'hidden' : 'visible'}`,
  ];
  if (environment.canvases.length === 0) lines.push('Canvas: none');
  for (const canvas of environment.canvases) {
    lines.push(`Canvas #${canvas.index}: ${canvas.cssWidth}×${canvas.cssHeight} CSS px / ${canvas.width}×${canvas.height} backing pixels`);
  }
  return lines;
}

function formatConsole(tables: DiagnosticsTables): string[] {
  const lines = [
    `Console: ${tables.consoleEntries.length} entries, ${tables.consoleDropped} dropped, ${tables.consoleChars} chars`,
  ];
  for (const entry of tables.consoleEntries) {
    lines.push(`[+${seconds(entry.elapsedMs)}s] [${entry.level}] ${entry.text.replace(/\n/g, '\n    ')}`);
  }
  return lines;
}

function formatEvents(tables: DiagnosticsTables): string[] {
  const lines = [
    `Pointer events: ${tables.eventCount} entries, ${tables.eventDropped} dropped`,
    [
      '  ' + 't(s)'.padStart(8),
      'type'.padEnd(10),
      'id'.padStart(3),
      'device'.padEnd(7),
      'buttons'.padStart(7),
      'x'.padStart(8),
      'y'.padStart(9),
      'inside'.padStart(6),
    ].join(' '),
  ];
  const { events, eventStride } = tables;
  for (let offset = 0; offset < events.length; offset += eventStride) {
    const kind = POINTER_EVENT_KIND_NAMES[events[offset + 1]] ?? String(events[offset + 1]);
    lines.push([
      `  ${seconds(events[offset]).padStart(8)}`,
      kind.padEnd(10),
      String(events[offset + 2]).padStart(3),
      deviceName(events[offset + 3]).padEnd(7),
      String(events[offset + 4]).padStart(7),
      coordinate(events[offset + 5]).padStart(8),
      coordinate(events[offset + 6]).padStart(9),
      (events[offset + 7] ? 'yes' : 'no').padStart(6),
    ].join(' '));
  }
  return lines;
}

function formatBoundaries(tables: DiagnosticsTables): string[] {
  const lines = [
    `Pointer boundaries: ${tables.boundaries.length} entries, ${tables.boundaryDropped} dropped`,
  ];
  for (const entry of tables.boundaries) {
    lines.push(`[+${seconds(entry.elapsedMs)}s] ${entry.kind.padEnd(5)} ${entry.detail}`);
  }
  return lines;
}

function formatPublishes(tables: DiagnosticsTables): string[] {
  const lines = [
    `Pointer publishes: ${tables.publishCount} entries, ${tables.publishDropped} dropped`,
    [
      '  ' + 't(s)'.padStart(8),
      'id'.padStart(3),
      'device'.padEnd(7),
      'action'.padStart(6),
      'client x'.padStart(8),
      'client y'.padStart(9),
      'render x'.padStart(8),
      'render y'.padStart(9),
      'tool'.padEnd(7),
      'size'.padStart(7),
      'candidates',
    ].join(' '),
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
      actionName(publishes[offset + 3]).padStart(6),
      coordinate(publishes[offset + 4]).padStart(8),
      coordinate(publishes[offset + 5]).padStart(9),
      coordinate(publishes[offset + 6]).padStart(8),
      coordinate(publishes[offset + 7]).padStart(9),
      (TOOL_TYPE_NAMES[publishes[offset + 12]] ?? String(publishes[offset + 12])).padEnd(7),
      toolSize(publishes[offset + 13]).padStart(7),
      `${count}[${ids.join(',')}]`,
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
    'n1paper diagnostics',
    `Generated: ${generatedAt.toISOString()} (local ${localTimestamp(generatedAt)})`,
    `Covered: ${seconds(tables.elapsedMs)} s`,
    ...formatEnvironment(environment),
    `Average sample write: ${tables.averageWriteMicroseconds.toFixed(2)} µs`,
  ];
  return [
    ...header,
    '',
    '— Console (oldest first) —',
    ...formatConsole(tables),
    '',
    '— Pointer events —',
    ...formatEvents(tables),
    '',
    '— Pointer boundaries —',
    ...formatBoundaries(tables),
    '',
    '— Pointer publishes —',
    ...formatPublishes(tables),
    '',
  ].join('\n');
}
