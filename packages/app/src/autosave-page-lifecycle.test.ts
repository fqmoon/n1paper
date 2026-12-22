// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { installAutosavePageLifecycle } from './autosave-page-lifecycle';

class SchedulerStub {
  hasUnsavedChanges = false;
  requestImmediateSave = vi.fn();
  private _listener: ((hasUnsavedChanges: boolean) => void) | undefined;

  subscribeUnsavedChanges(listener: (hasUnsavedChanges: boolean) => void): () => void {
    this._listener = listener;
    listener(this.hasUnsavedChanges);
    return () => { this._listener = undefined; };
  }

  setUnsavedChanges(hasUnsavedChanges: boolean): void {
    this.hasUnsavedChanges = hasUnsavedChanges;
    this._listener?.(hasUnsavedChanges);
  }
}

let cleanup: (() => void) | undefined;
let visibilityStateDescriptor: PropertyDescriptor | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  if (visibilityStateDescriptor) Object.defineProperty(document, 'visibilityState', visibilityStateDescriptor);
  else delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
  visibilityStateDescriptor = undefined;
});

test('hidden visibility immediately requests an autosave', () => {
  const scheduler = new SchedulerStub();
  cleanup = installAutosavePageLifecycle(scheduler);
  visibilityStateDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

  document.dispatchEvent(new Event('visibilitychange'));

  expect(scheduler.requestImmediateSave).toHaveBeenCalledOnce();
});

test('beforeunload does not prevent navigation when clean', () => {
  const scheduler = new SchedulerStub();
  cleanup = installAutosavePageLifecycle(scheduler);
  const event = new Event('beforeunload', { cancelable: true });

  window.dispatchEvent(event);

  expect(scheduler.requestImmediateSave).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test('beforeunload ends input, immediately saves, and prevents navigation when dirty', () => {
  const scheduler = new SchedulerStub();
  const endActiveStroke = vi.fn();
  cleanup = installAutosavePageLifecycle(scheduler, endActiveStroke);
  scheduler.setUnsavedChanges(true);
  const event = new Event('beforeunload', { cancelable: true });

  window.dispatchEvent(event);

  expect(endActiveStroke).toHaveBeenCalledOnce();
  expect(scheduler.requestImmediateSave).toHaveBeenCalledOnce();
  expect(event.defaultPrevented).toBe(true);
});

test('beforeunload prevents navigation for a dirty Shader draft without autosave', () => {
  const scheduler = new SchedulerStub();
  let dirty = false;
  const listeners = new Set<(value: boolean) => void>();
  const shaderDraft = {
    get hasUnsavedChanges() { return dirty; },
    subscribeUnsavedChanges(listener: (value: boolean) => void) {
      listeners.add(listener);
      listener(dirty);
      return () => listeners.delete(listener);
    },
  };
  cleanup = installAutosavePageLifecycle(scheduler, () => {}, document, window, shaderDraft);
  dirty = true;
  listeners.forEach((listener) => listener(true));
  const event = new Event('beforeunload', { cancelable: true });

  window.dispatchEvent(event);

  expect(scheduler.requestImmediateSave).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
});

test('pagehide ends input and immediately requests a save without preventing navigation', () => {
  const scheduler = new SchedulerStub();
  const endActiveStroke = vi.fn();
  cleanup = installAutosavePageLifecycle(scheduler, endActiveStroke);
  const event = new Event('pagehide', { cancelable: true });

  window.dispatchEvent(event);

  expect(endActiveStroke).toHaveBeenCalledOnce();
  expect(scheduler.requestImmediateSave).toHaveBeenCalledOnce();
  expect(event.defaultPrevented).toBe(false);
});

test('pagehide does not prevent navigation when clean', () => {
  const scheduler = new SchedulerStub();
  cleanup = installAutosavePageLifecycle(scheduler);
  const event = new Event('pagehide', { cancelable: true });

  window.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(false);
});

test('cleanup removes the pagehide listener', () => {
  const scheduler = new SchedulerStub();
  cleanup = installAutosavePageLifecycle(scheduler);
  cleanup();
  cleanup = undefined;

  window.dispatchEvent(new Event('pagehide'));

  expect(scheduler.requestImmediateSave).not.toHaveBeenCalled();
});
