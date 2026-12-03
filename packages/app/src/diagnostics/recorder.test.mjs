// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import {
  CONSOLE_ENTRY_CAPACITY,
  CONSOLE_ENTRY_MAX_CHARS,
  CONSOLE_TOTAL_CHARS,
  DiagnosticsRecorder,
  POINTER_EVENT_CAPACITY,
  POINTER_EVENT_MOVE,
  POINTER_EVENT_STRIDE,
  POINTER_PUBLISH_CAPACITY,
  POINTER_PUBLISH_STRIDE,
} from './recorder';

function createRecorder() {
  let now = 0;
  const recorder = new DiagnosticsRecorder({ clock: () => now });
  return { recorder, advance: (ms) => { now += ms; }, at: () => now };
}

test('keeps console entries in order and counts what it dropped', () => {
  const { recorder, advance } = createRecorder();
  advance(5);
  recorder.recordConsole('log', 'first');
  advance(5);
  recorder.recordConsole('warn', 'second');

  const snapshot = recorder.snapshot();
  expect(snapshot.consoleEntries.map((entry) => entry.text)).toEqual(['first', 'second']);
  expect(snapshot.consoleEntries.map((entry) => entry.level)).toEqual(['log', 'warn']);
  expect(snapshot.consoleEntries.map((entry) => entry.elapsedMs)).toEqual([5, 10]);
  expect(snapshot.consoleDropped).toBe(0);
});

test('overwrites the oldest console entry once the ring is full', () => {
  const { recorder } = createRecorder();
  for (let index = 0; index < CONSOLE_ENTRY_CAPACITY + 2; index += 1) {
    recorder.recordConsole('log', `entry ${index}`);
  }

  const snapshot = recorder.snapshot();
  expect(snapshot.consoleEntries).toHaveLength(CONSOLE_ENTRY_CAPACITY);
  expect(snapshot.consoleEntries[0].text).toBe('entry 2');
  expect(snapshot.consoleEntries.at(-1).text).toBe(`entry ${CONSOLE_ENTRY_CAPACITY + 1}`);
  expect(snapshot.consoleDropped).toBe(2);
});

test('truncates one long console entry and marks the cut', () => {
  const { recorder } = createRecorder();
  recorder.recordConsole('error', 'x'.repeat(CONSOLE_ENTRY_MAX_CHARS + 10));

  const [entry] = recorder.snapshot().consoleEntries;
  expect(entry.text.startsWith('x'.repeat(CONSOLE_ENTRY_MAX_CHARS))).toBe(true);
  expect(entry.text).toContain('…(+10)');
});

test('drops old console entries to stay inside the character budget', () => {
  const { recorder } = createRecorder();
  const perEntry = CONSOLE_ENTRY_MAX_CHARS;
  const count = Math.ceil(CONSOLE_TOTAL_CHARS / perEntry) + 3;
  for (let index = 0; index < count; index += 1) recorder.recordConsole('log', String(index).padEnd(perEntry, 'y'));

  const snapshot = recorder.snapshot();
  expect(snapshot.consoleChars).toBeLessThanOrEqual(CONSOLE_TOTAL_CHARS);
  expect(snapshot.consoleDropped).toBeGreaterThan(0);
  expect(snapshot.consoleEntries.length).toBeLessThan(count);
});

test('orders pointer events oldest-first across the ring wrap', () => {
  const { recorder } = createRecorder();
  const total = POINTER_EVENT_CAPACITY + 3;
  for (let index = 0; index < total; index += 1) {
    recorder.recordPointerEvent(POINTER_EVENT_MOVE, index, 2, 0, index, index, true);
  }

  const { events, eventCount, eventDropped, eventStride } = recorder.snapshot();
  expect(eventStride).toBe(POINTER_EVENT_STRIDE);
  expect(eventCount).toBe(POINTER_EVENT_CAPACITY);
  expect(eventDropped).toBe(3);
  expect(events[2]).toBe(3);
  expect(events[(eventCount - 1) * eventStride + 2]).toBe(total - 1);
});

test('records a cleared publication with no selection', () => {
  const { recorder } = createRecorder();
  const candidateIds = [4, 7, -1];
  recorder.recordPointerPublish(-1, 0, 0, -1, -1, -1, -1, 2, candidateIds, 0, 0);

  const { publishes, publishStride, publishCount } = recorder.snapshot();
  expect(publishCount).toBe(1);
  expect(publishStride).toBe(POINTER_PUBLISH_STRIDE);
  expect(publishes[1]).toBe(-1);
  expect(publishes[8]).toBe(2);
  expect([publishes[9], publishes[10], publishes[11]]).toEqual([4, 7, -1]);
  // A cleared publication carries no tool, so the tool columns read as zero.
  expect([publishes[12], publishes[13]]).toEqual([0, 0]);
});

test('stores the real candidate count when the table is longer than the slots', () => {
  const { recorder } = createRecorder();
  recorder.recordPointerPublish(3, 2, 1, 10, 20, 40, 80, 6, [3, 5, 9], 2, 0.003);

  const { publishes } = recorder.snapshot();
  expect(publishes[8]).toBe(6);
  expect([publishes[9], publishes[10], publishes[11]]).toEqual([3, 5, 9]);
  expect(publishes[12]).toBe(2);
  expect(publishes[13]).toBeCloseTo(0.003, 6);
});

test('wraps the publish ring and reports dropped samples', () => {
  const { recorder } = createRecorder();
  for (let index = 0; index < POINTER_PUBLISH_CAPACITY + 1; index += 1) {
    recorder.recordPointerPublish(index, 2, 1, 0, 0, 0, 0, 0, [], 1, 0.002);
  }

  const { publishCount, publishDropped, publishes, publishStride } = recorder.snapshot();
  expect(publishCount).toBe(POINTER_PUBLISH_CAPACITY);
  expect(publishDropped).toBe(1);
  expect(publishes[1]).toBe(1);
  expect(publishes[(POINTER_PUBLISH_CAPACITY - 1) * publishStride + 1]).toBe(POINTER_PUBLISH_CAPACITY);
});

test('reports the measured cost of one sample write', () => {
  // A clock that advances on every read: one write reads it twice, so the
  // second read is the cost that gets accumulated.
  let reads = 0;
  const recorder = new DiagnosticsRecorder({ clock: () => { reads += 1; return reads; } });
  recorder.recordPointerEvent(POINTER_EVENT_MOVE, 1, 2, 0, 0, 0, true);
  recorder.recordPointerEvent(POINTER_EVENT_MOVE, 1, 2, 0, 0, 0, true);

  expect(recorder.snapshot().averageWriteMicroseconds).toBeCloseTo(1000, 5);
});
