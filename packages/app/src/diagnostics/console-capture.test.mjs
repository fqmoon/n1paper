// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { describeDiagnosticArguments, describeDiagnosticValue, installConsoleCapture } from './console-capture';

const uninstallers = [];

afterEach(() => {
  while (uninstallers.length > 0) uninstallers.pop()();
});

function install(extra = {}) {
  const entries = [];
  const sink = { recordConsole: (level, text) => entries.push({ level, text }) };
  const uninstall = installConsoleCapture({ sink, ...extra });
  uninstallers.push(uninstall);
  return { entries, uninstall };
}

/** Patch a private console object so the shared test console stays untouched. */
function createConsoleTarget() {
  const calls = [];
  const target = {
    log: (...args) => calls.push(['log', args]),
    info: (...args) => calls.push(['info', args]),
    warn: (...args) => calls.push(['warn', args]),
    error: (...args) => calls.push(['error', args]),
  };
  return { target, calls };
}

test('records every patched level and still calls the original', () => {
  const { target, calls } = createConsoleTarget();
  const { entries } = install({ consoleTarget: target });

  target.log('hello');
  target.warn('careful', 42);
  target.error(new Error('boom'));

  expect(entries.map((entry) => entry.level)).toEqual(['log', 'warn', 'error']);
  expect(entries[0].text).toBe('hello');
  expect(entries[1].text).toBe('careful 42');
  expect(entries[2].text).toContain('Error: boom');
  expect(calls).toHaveLength(3);
  expect(calls[0]).toEqual(['log', ['hello']]);
});

test('restores the original console methods on uninstall', () => {
  const { target } = createConsoleTarget();
  const original = { ...target };
  const { uninstall } = install({ consoleTarget: target });
  expect(target.log).not.toBe(original.log);

  uninstall();
  expect(target.log).toBe(original.log);
  expect(target.error).toBe(original.error);
});

test('records uncaught errors and unhandled rejections from the window', async () => {
  const { entries } = install({ consoleTarget: createConsoleTarget().target });

  window.dispatchEvent(new ErrorEvent('error', { message: 'uncaught problem' }));
  const rejection = new Event('unhandledrejection');
  rejection.reason = new Error('rejected');
  window.dispatchEvent(rejection);

  const texts = entries.map((entry) => entry.text);
  expect(texts[0]).toContain('uncaught problem');
  expect(texts[1]).toContain('Unhandled promise rejection');
  expect(texts[1]).toContain('Error: rejected');
});

test('a failing sink never breaks the console call', () => {
  const { target, calls } = createConsoleTarget();
  const sink = { recordConsole: vi.fn(() => { throw new Error('sink failed'); }) };
  uninstallers.push(installConsoleCapture({ sink, consoleTarget: target }));

  expect(() => target.log('still works')).not.toThrow();
  expect(calls).toHaveLength(1);
});

test('describes errors, plain objects and unsafe values without throwing', () => {
  expect(describeDiagnosticValue(new RangeError('nope'))).toContain('RangeError: nope');
  expect(describeDiagnosticValue({ x: 1, y: 'two' })).toBe('{x: 1, y: two}');
  expect(describeDiagnosticValue(null)).toBe('null');
  expect(describeDiagnosticValue(undefined)).toBe('undefined');

  const cyclic = { name: 'loop' };
  cyclic.self = cyclic;
  expect(() => describeDiagnosticValue(cyclic)).not.toThrow();

  const hostile = {};
  Object.defineProperty(hostile, 'boom', { enumerable: true, get() { throw new Error('getter failed'); } });
  expect(() => describeDiagnosticValue(hostile)).not.toThrow();
});

test('joins several arguments into one console line', () => {
  expect(describeDiagnosticArguments(['a', 1, true])).toBe('a 1 true');
});
