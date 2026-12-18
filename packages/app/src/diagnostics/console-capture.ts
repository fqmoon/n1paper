// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Capture console output and fatal errors into the diagnostics recorder.
 *
 * The App and the SDK share one `console` object, so patching it here covers
 * every existing call site without touching any of them: no `console.*` call
 * needs to be added, removed or rewritten. The patched methods still call the
 * original, so what the real console shows does not change.
 */

import { CONSOLE_ENTRY_MAX_CHARS, type DiagnosticsConsoleLevel } from './recorder';

export interface DiagnosticsConsoleSink {
  recordConsole(level: DiagnosticsConsoleLevel, text: string): void;
}

const PATCHED_LEVELS: readonly DiagnosticsConsoleLevel[] = ['debug', 'log', 'info', 'warn', 'error', 'trace'];

/** Object logs are described shallowly: deep serialization can cycle and is slow. */
const MAX_OBJECT_KEYS = 6;
const MAX_STACK_CHARS = 1200;

function describeStack(stack: string | undefined): string {
  if (!stack) return '';
  return stack.length > MAX_STACK_CHARS ? `${stack.slice(0, MAX_STACK_CHARS)}…` : stack;
}

function describeError(error: Error): string {
  const stack = describeStack(error.stack);
  return stack ? `${error.name}: ${error.message}\n${stack}` : `${error.name}: ${error.message}`;
}

function describePlainObject(value: object): string {
  const name = value.constructor?.name;
  const prefix = name && name !== 'Object' ? `${name} ` : '';
  let keys: string[];
  try {
    keys = Object.keys(value);
  } catch {
    return `${prefix}{…}`;
  }
  const shown = keys.slice(0, MAX_OBJECT_KEYS).map((key) => {
    let described: string;
    try {
      described = describeDiagnosticValue((value as Record<string, unknown>)[key]);
    } catch {
      described = '?';
    }
    return `${key}: ${described}`;
  });
  if (keys.length > MAX_OBJECT_KEYS) shown.push(`…+${keys.length - MAX_OBJECT_KEYS}`);
  return `${prefix}{${shown.join(', ')}}`;
}

/** Render one logged value. Never throws: a recorder must not break logging. */
export function describeDiagnosticValue(value: unknown): string {
  try {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return describeError(value);
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'object') return describePlainObject(value);
    return String(value);
  } catch {
    return '<undescribable log argument>';
  }
}

export function describeDiagnosticArguments(args: readonly unknown[]): string {
  const text = args.map((value) => describeDiagnosticValue(value)).join(' ');
  return text.length > CONSOLE_ENTRY_MAX_CHARS ? text.slice(0, CONSOLE_ENTRY_MAX_CHARS) : text;
}

function describeUncaughtError(event: ErrorEvent): string {
  const location = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : '';
  const error = event.error instanceof Error ? describeError(event.error) : '';
  return [event.message, location, error].filter((part) => part).join('\n');
}

function describeUnhandledRejection(event: PromiseRejectionEvent): string {
  return `Unhandled promise rejection: ${describeDiagnosticValue(event.reason)}`;
}

export interface ConsoleCaptureOptions {
  sink: DiagnosticsConsoleSink;
  consoleTarget?: Console;
  windowTarget?: Window;
}

/**
 * Patch `console` and install error hooks. Returns an uninstall function that
 * restores the originals and removes the hooks.
 */
export function installConsoleCapture({ sink, consoleTarget = console, windowTarget = window }: ConsoleCaptureOptions): () => void {
  const target = consoleTarget as unknown as Record<string, unknown>;
  const originals = new Map<DiagnosticsConsoleLevel, (...args: unknown[]) => void>();

  for (const level of PATCHED_LEVELS) {
    const original = target[level];
    if (typeof original !== 'function') continue;
    const originalMethod = original as (...args: unknown[]) => void;
    originals.set(level, originalMethod);
    target[level] = function patchedConsoleMethod(this: unknown, ...args: unknown[]): void {
      try {
        sink.recordConsole(level, describeDiagnosticArguments(args));
      } catch {
        // A recorder failure must never become a logging failure.
      }
      originalMethod.apply(this ?? consoleTarget, args);
    };
  }

  const onError = (event: ErrorEvent) => {
    try { sink.recordConsole('error', describeUncaughtError(event)); } catch { /* ignore */ }
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    try { sink.recordConsole('error', describeUnhandledRejection(event)); } catch { /* ignore */ }
  };
  windowTarget.addEventListener('error', onError);
  windowTarget.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    for (const [level, original] of originals) target[level] = original;
    windowTarget.removeEventListener('error', onError);
    windowTarget.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
