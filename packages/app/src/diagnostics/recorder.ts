// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Always-on diagnostics recorder.
 *
 * Console text, uncaught errors and pointer-pipeline samples are recorded
 * continuously into pre-allocated ring buffers, so exporting is a pure read.
 * A freeze that happened a minute ago can still be reported afterwards,
 * without reproducing it while "recording".
 *
 * Hot-path rules this module keeps:
 * - pointer writes only store numbers; no strings, no objects, no DOM reads;
 * - formatting happens once, at export time;
 * - capacity is fixed, so memory never grows at runtime.
 */

export const CONSOLE_ENTRY_CAPACITY = 512;
export const CONSOLE_ENTRY_MAX_CHARS = 512;
export const CONSOLE_TOTAL_CHARS = 256 * 1024;

/** One sample per DOM pointer event: t, kind, id, device, buttons, x, y, inside. */
export const POINTER_EVENT_STRIDE = 8;
export const POINTER_EVENT_CAPACITY = 8192;

/**
 * One sample per Pointer publication: t, id, device, action, clientX, clientY,
 * renderX, renderY, candidate count, up to three candidate ids, tool type and
 * tool size. The tool columns ride along because the tool is part of the snapshot.
 */
export const POINTER_PUBLISH_STRIDE = 14;
export const POINTER_PUBLISH_CAPACITY = 8192;
export const POINTER_MAX_CANDIDATE_IDS = 3;

/**
 * Boundary events are rare (one per pointer entering or leaving the canvas), so
 * they keep preformatted text instead of float samples: the part that matters
 * here is "which element", and those cannot be stored as numbers.
 */
export const POINTER_BOUNDARY_CAPACITY = 256;
export const POINTER_BOUNDARY_MAX_CHARS = 512;

export type DiagnosticsConsoleLevel = 'debug' | 'log' | 'info' | 'warn' | 'error' | 'trace';

/** DOM pointer event kinds. Numbers keep the sample array free of strings. */
export const POINTER_EVENT_ENTER = 1;
export const POINTER_EVENT_LEAVE = 2;
export const POINTER_EVENT_DOWN = 3;
export const POINTER_EVENT_MOVE = 4;
export const POINTER_EVENT_UP = 5;
export const POINTER_EVENT_CANCEL = 6;
export const POINTER_EVENT_CAPTURE = 7;
export const POINTER_EVENT_LOST_CAPTURE = 8;

export const POINTER_EVENT_KIND_NAMES: Readonly<Record<number, string>> = {
  [POINTER_EVENT_ENTER]: 'enter',
  [POINTER_EVENT_LEAVE]: 'leave',
  [POINTER_EVENT_DOWN]: 'down',
  [POINTER_EVENT_MOVE]: 'move',
  [POINTER_EVENT_UP]: 'up',
  [POINTER_EVENT_CANCEL]: 'cancel',
  [POINTER_EVENT_CAPTURE]: 'capture',
  [POINTER_EVENT_LOST_CAPTURE]: 'lostcapture',
};

export interface DiagnosticsConsoleEntry {
  /** Milliseconds since the recorder started. */
  readonly elapsedMs: number;
  readonly level: DiagnosticsConsoleLevel;
  readonly text: string;
}

/** One boundary event as exported: a kind plus a preformatted detail clause. */
export interface DiagnosticsPointerBoundary {
  /** Milliseconds since the recorder started. */
  readonly elapsedMs: number;
  readonly kind: string;
  readonly detail: string;
}

/** One immutable read of the whole buffer state, taken at export time. */
export interface DiagnosticsTables {
  readonly elapsedMs: number;
  readonly consoleEntries: readonly DiagnosticsConsoleEntry[];
  readonly boundaries: readonly DiagnosticsPointerBoundary[];
  readonly boundaryDropped: number;
  readonly consoleDropped: number;
  readonly consoleChars: number;
  readonly eventStride: number;
  readonly eventCount: number;
  readonly eventDropped: number;
  readonly events: Float32Array;
  readonly publishStride: number;
  readonly publishCount: number;
  readonly publishDropped: number;
  readonly publishes: Float32Array;
  /** Mean cost of one sample write, in microseconds. */
  readonly averageWriteMicroseconds: number;
}

/**
 * What CanvasInput reports. Declared here so the input layer depends on the
 * recorder contract only, never on the App-owned singleton.
 */
export interface CanvasDiagnosticsSink {
  recordPointerEvent(kind: number, pointerId: number, device: number, buttons: number, clientX: number, clientY: number, inside: boolean): void;
  recordPointerPublish(pointerId: number, device: number, action: number, clientX: number, clientY: number, renderX: number, renderY: number, candidateCount: number, candidateIds: ArrayLike<number>, toolType: number, toolSize: number): void;
  /** Optional so a test sink that ignores boundary detail keeps working. */
  recordPointerBoundary?(kind: string, detail: string): void;
}

function readClock(clock: () => number): number {
  const value = clock();
  return Number.isFinite(value) ? value : 0;
}

function truncateConsoleText(text: string): string {
  if (text.length <= CONSOLE_ENTRY_MAX_CHARS) return text;
  return `${text.slice(0, CONSOLE_ENTRY_MAX_CHARS)}…(+${text.length - CONSOLE_ENTRY_MAX_CHARS})`;
}

export class DiagnosticsRecorder implements CanvasDiagnosticsSink {
  private readonly _now: () => number;
  private readonly _startedAt: number;

  private readonly _consoleEntries: (DiagnosticsConsoleEntry | null)[] =
    new Array<DiagnosticsConsoleEntry | null>(CONSOLE_ENTRY_CAPACITY).fill(null);
  private _consoleHead = 0;
  private _consoleCount = 0;
  private _consoleChars = 0;
  private _consoleDropped = 0;

  private readonly _events = new Float32Array(POINTER_EVENT_CAPACITY * POINTER_EVENT_STRIDE);
  private _eventWrite = 0;
  private _eventCount = 0;
  private _eventDropped = 0;

  private readonly _publishes = new Float32Array(POINTER_PUBLISH_CAPACITY * POINTER_PUBLISH_STRIDE);
  private _publishWrite = 0;
  private _publishCount = 0;
  private _publishDropped = 0;

  private readonly _boundaries: (DiagnosticsPointerBoundary | null)[] =
    new Array<DiagnosticsPointerBoundary | null>(POINTER_BOUNDARY_CAPACITY).fill(null);
  private _boundaryHead = 0;
  private _boundaryCount = 0;
  private _boundaryDropped = 0;

  private _writeCount = 0;
  private _writeMilliseconds = 0;

  constructor({ clock = () => performance.now() }: { clock?: () => number } = {}) {
    this._now = clock;
    this._startedAt = readClock(this._now);
  }

  recordConsole(level: DiagnosticsConsoleLevel, text: string): void {
    const entry: DiagnosticsConsoleEntry = {
      elapsedMs: readClock(this._now) - this._startedAt,
      level,
      text: truncateConsoleText(text),
    };
    while (this._consoleCount > 0
      && (this._consoleCount >= CONSOLE_ENTRY_CAPACITY || this._consoleChars + entry.text.length > CONSOLE_TOTAL_CHARS)) {
      const oldest = this._consoleEntries[this._consoleHead];
      if (!oldest) break;
      this._consoleEntries[this._consoleHead] = null;
      this._consoleHead = (this._consoleHead + 1) % CONSOLE_ENTRY_CAPACITY;
      this._consoleCount -= 1;
      this._consoleChars -= oldest.text.length;
      this._consoleDropped += 1;
    }
    const index = (this._consoleHead + this._consoleCount) % CONSOLE_ENTRY_CAPACITY;
    this._consoleEntries[index] = entry;
    this._consoleCount += 1;
    this._consoleChars += entry.text.length;
  }

  /** Hot path: numbers only, fixed shape, no allocation. */
  recordPointerEvent(kind: number, pointerId: number, device: number, buttons: number, clientX: number, clientY: number, inside: boolean): void {
    const started = readClock(this._now);
    const base = this._eventWrite % POINTER_EVENT_CAPACITY * POINTER_EVENT_STRIDE;
    const samples = this._events;
    samples[base] = started - this._startedAt;
    samples[base + 1] = kind;
    samples[base + 2] = pointerId;
    samples[base + 3] = device;
    samples[base + 4] = buttons;
    samples[base + 5] = clientX;
    samples[base + 6] = clientY;
    samples[base + 7] = inside ? 1 : 0;
    this._advanceEvent();
    this._measure(started);
  }

  /**
   * Hot path. `candidateIds` holds the first slots only; `candidateCount` is the
   * real table size, so a truncated table still reads as "more than three".
   */
  recordPointerPublish(pointerId: number, device: number, action: number, clientX: number, clientY: number, renderX: number, renderY: number, candidateCount: number, candidateIds: ArrayLike<number>, toolType: number, toolSize: number): void {
    const started = readClock(this._now);
    const base = this._publishWrite % POINTER_PUBLISH_CAPACITY * POINTER_PUBLISH_STRIDE;
    const samples = this._publishes;
    samples[base] = started - this._startedAt;
    samples[base + 1] = pointerId;
    samples[base + 2] = device;
    samples[base + 3] = action;
    samples[base + 4] = clientX;
    samples[base + 5] = clientY;
    samples[base + 6] = renderX;
    samples[base + 7] = renderY;
    samples[base + 8] = candidateCount;
    for (let index = 0; index < POINTER_MAX_CANDIDATE_IDS; index += 1) {
      // Slots past the real table size carry no information, so they read as -1
      // rather than whatever the reused scratch array held last time.
      samples[base + 9 + index] = index < candidateCount && index < candidateIds.length ? candidateIds[index] : -1;
    }
    samples[base + 12] = toolType;
    samples[base + 13] = toolSize;
    this._advancePublish();
    this._measure(started);
  }

  /**
   * Boundary detail is rare, so it may format a string on the way in. Still no
   * DOM reads here: the caller formats, this only stores.
   */
  recordPointerBoundary(kind: string, detail: string): void {
    const entry: DiagnosticsPointerBoundary = {
      elapsedMs: readClock(this._now) - this._startedAt,
      kind,
      detail: detail.length <= POINTER_BOUNDARY_MAX_CHARS ? detail : `${detail.slice(0, POINTER_BOUNDARY_MAX_CHARS)}…`,
    };
    if (this._boundaryCount >= POINTER_BOUNDARY_CAPACITY) {
      this._boundaries[this._boundaryHead] = null;
      this._boundaryHead = (this._boundaryHead + 1) % POINTER_BOUNDARY_CAPACITY;
      this._boundaryCount -= 1;
      this._boundaryDropped += 1;
    }
    this._boundaries[(this._boundaryHead + this._boundaryCount) % POINTER_BOUNDARY_CAPACITY] = entry;
    this._boundaryCount += 1;
  }

  snapshot(): DiagnosticsTables {
    return {
      elapsedMs: readClock(this._now) - this._startedAt,
      consoleEntries: this._orderedConsoleEntries(),
      boundaries: this._orderedBoundaries(),
      boundaryDropped: this._boundaryDropped,
      consoleDropped: this._consoleDropped,
      consoleChars: this._consoleChars,
      eventStride: POINTER_EVENT_STRIDE,
      eventCount: this._eventCount,
      eventDropped: this._eventDropped,
      events: this._unwrap(this._events, POINTER_EVENT_STRIDE, POINTER_EVENT_CAPACITY, this._eventCount, this._eventWrite),
      publishStride: POINTER_PUBLISH_STRIDE,
      publishCount: this._publishCount,
      publishDropped: this._publishDropped,
      publishes: this._unwrap(this._publishes, POINTER_PUBLISH_STRIDE, POINTER_PUBLISH_CAPACITY, this._publishCount, this._publishWrite),
      averageWriteMicroseconds: this._writeCount === 0 ? 0 : this._writeMilliseconds * 1000 / this._writeCount,
    };
  }

  private _advanceEvent(): void {
    this._eventWrite = (this._eventWrite + 1) % POINTER_EVENT_CAPACITY;
    if (this._eventCount < POINTER_EVENT_CAPACITY) this._eventCount += 1;
    else this._eventDropped += 1;
  }

  private _advancePublish(): void {
    this._publishWrite = (this._publishWrite + 1) % POINTER_PUBLISH_CAPACITY;
    if (this._publishCount < POINTER_PUBLISH_CAPACITY) this._publishCount += 1;
    else this._publishDropped += 1;
  }

  /** One extra clock read per write: without it the reported cost is a guess. */
  private _measure(started: number): void {
    this._writeCount += 1;
    this._writeMilliseconds += readClock(this._now) - started;
  }

  private _orderedConsoleEntries(): DiagnosticsConsoleEntry[] {
    const entries: DiagnosticsConsoleEntry[] = [];
    for (let index = 0; index < this._consoleCount; index += 1) {
      const entry = this._consoleEntries[(this._consoleHead + index) % CONSOLE_ENTRY_CAPACITY];
      if (entry) entries.push(entry);
    }
    return entries;
  }

  private _orderedBoundaries(): DiagnosticsPointerBoundary[] {
    const entries: DiagnosticsPointerBoundary[] = [];
    for (let index = 0; index < this._boundaryCount; index += 1) {
      const entry = this._boundaries[(this._boundaryHead + index) % POINTER_BOUNDARY_CAPACITY];
      if (entry) entries.push(entry);
    }
    return entries;
  }

  /**
   * Copy the ring out oldest-first, so the exported text reads chronologically.
   * A partly filled ring starts at 0; a full one starts at the next write slot,
   * which is where the oldest surviving sample sits.
   */
  private _unwrap(source: Float32Array, stride: number, capacity: number, count: number, writeIndex: number): Float32Array {
    const copy = new Float32Array(count * stride);
    if (count === 0) return copy;
    let cursor = count < capacity ? 0 : writeIndex;
    let written = 0;
    for (let index = 0; index < count; index += 1) {
      copy.set(source.subarray(cursor * stride, cursor * stride + stride), written);
      written += stride;
      cursor = (cursor + 1) % capacity;
    }
    return copy;
  }
}
