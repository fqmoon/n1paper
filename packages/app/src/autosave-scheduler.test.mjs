// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { AutosaveScheduler } from './autosave-scheduler';

afterEach(() => {
    vi.useRealTimers();
});

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

test('multiple change events share one debounce and save the final snapshot', async () => {
    vi.useFakeTimers();
    const saveCurrentPaper = vi.fn(async () => {});
    const scheduler = new AutosaveScheduler({
        saveCurrentPaper, showError: vi.fn(),
    });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(2999);
    expect(saveCurrentPaper).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);
});

test('a change during a save is written after a new debounce without concurrent writes', async () => {
    vi.useFakeTimers();
    const firstSave = deferred();
    const saveCurrentPaper = vi.fn()
        .mockImplementationOnce(() => firstSave.promise)
        .mockResolvedValueOnce(undefined);
    const scheduler = new AutosaveScheduler({
        saveCurrentPaper,
        showError: vi.fn(),
    });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);

    firstSave.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2999);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
});

test('flush waits for an active autosave without creating a second write', async () => {
    vi.useFakeTimers();
    const firstSave = deferred();
    const saveCurrentPaper = vi.fn().mockImplementationOnce(() => firstSave.promise);
    const scheduler = new AutosaveScheduler({
        saveCurrentPaper,
        showError: vi.fn(),
    });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    const flush = scheduler.flush();
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);

    firstSave.resolve();
    await flush;
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);
});

test('flush immediately writes a pending autosave', async () => {
    vi.useFakeTimers();
    const saveCurrentPaper = vi.fn(async () => {});
    const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

    scheduler.requestAutoSave();
    await scheduler.flush();

    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);
});

test('discardPending discards a pending debounced autosave without writing it', async () => {
  vi.useFakeTimers();
  const saveCurrentPaper = vi.fn(async () => {});
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  scheduler.discardPending();
  await vi.advanceTimersByTimeAsync(3000);

  expect(saveCurrentPaper).not.toHaveBeenCalled();
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('waitForIdle waits for a running autosave', async () => {
  vi.useFakeTimers();
  const firstSave = deferred();
  const saveCurrentPaper = vi.fn().mockImplementationOnce(() => firstSave.promise);
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  const idle = scheduler.waitForIdle();
  let finished = false;
  void idle.then(() => { finished = true; });

  await Promise.resolve();
  expect(finished).toBe(false);
  firstSave.resolve();
  await idle;
  expect(finished).toBe(true);
});

test('discardPending and waitForIdle preserve a running autosave but discard the next debounce', async () => {
  vi.useFakeTimers();
  const firstSave = deferred();
  const saveCurrentPaper = vi.fn()
    .mockImplementationOnce(() => firstSave.promise)
    .mockResolvedValueOnce(undefined);
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  scheduler.requestAutoSave();
  scheduler.discardPending();
  const idle = scheduler.waitForIdle();
  let finished = false;
  void idle.then(() => { finished = true; });

  await Promise.resolve();
  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  expect(finished).toBe(false);
  firstSave.resolve();
  await idle;
  await vi.advanceTimersByTimeAsync(3000);

  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('waitForIdle immediately resolves without changing an idle scheduler', async () => {
  const saveCurrentPaper = vi.fn(async () => {});
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  await scheduler.waitForIdle();

  expect(saveCurrentPaper).not.toHaveBeenCalled();
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('flush is a no-op without a pending or running save', async () => {
    const saveCurrentPaper = vi.fn(async () => {});
    const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

    await scheduler.flush();

  expect(saveCurrentPaper).not.toHaveBeenCalled();
});

test('immediate save cancels the debounce and does not create a manual waiter', async () => {
  vi.useFakeTimers();
  const saveCurrentPaper = vi.fn().mockRejectedValueOnce(new Error('save failed'));
  const showError = vi.fn();
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError });

  scheduler.requestAutoSave();
  scheduler.requestImmediateSave();
  await Promise.resolve();

  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  expect(showError).toHaveBeenCalledWith('save failed');
  await vi.advanceTimersByTimeAsync(3000);
  expect(saveCurrentPaper).toHaveBeenCalledOnce();
});

test('tracks unsaved changes until the matching generation is persisted', async () => {
  vi.useFakeTimers();
  const firstSave = deferred();
  const saveCurrentPaper = vi.fn()
    .mockImplementationOnce(() => firstSave.promise)
    .mockResolvedValueOnce(undefined);
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  expect(scheduler.hasUnsavedChanges).toBe(false);
  scheduler.requestAutoSave();
  expect(scheduler.hasUnsavedChanges).toBe(true);
  await vi.advanceTimersByTimeAsync(3000);
  scheduler.requestAutoSave();
  firstSave.resolve();
  await Promise.resolve();

  expect(scheduler.hasUnsavedChanges).toBe(true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('failed saves remain dirty and flush retries them', async () => {
  vi.useFakeTimers();
  const saveCurrentPaper = vi.fn()
    .mockRejectedValueOnce(new Error('save failed'))
    .mockResolvedValueOnce(undefined);
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  expect(scheduler.hasUnsavedChanges).toBe(true);

  await scheduler.flush();
  expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('deferred autosave stays dirty and retries after a new debounce', async () => {
  vi.useFakeTimers();
  const saveCurrentPaper = vi.fn()
    .mockResolvedValueOnce('deferred')
    .mockResolvedValueOnce('saved');
  const showError = vi.fn();
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  expect(scheduler.hasUnsavedChanges).toBe(true);
  expect(showError).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(2999);
  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
  expect(scheduler.hasUnsavedChanges).toBe(false);
});

test('new changes reset a deferred autosave timer', async () => {
  vi.useFakeTimers();
  const saveCurrentPaper = vi.fn()
    .mockResolvedValueOnce('deferred')
    .mockResolvedValueOnce('saved');
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  await vi.advanceTimersByTimeAsync(1000);
  scheduler.requestAutoSave();

  await vi.advanceTimersByTimeAsync(2999);
  expect(saveCurrentPaper).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
});

test('immediate save queues after an active save without concurrent writes', async () => {
  vi.useFakeTimers();
  const firstSave = deferred();
  const secondSave = deferred();
  const saveCurrentPaper = vi.fn()
    .mockImplementationOnce(() => firstSave.promise)
    .mockImplementationOnce(() => secondSave.promise);
  const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

  scheduler.requestAutoSave();
  await vi.advanceTimersByTimeAsync(3000);
  scheduler.requestAutoSave();
  scheduler.requestImmediateSave();
  expect(saveCurrentPaper).toHaveBeenCalledOnce();

  firstSave.resolve();
  await Promise.resolve();
  expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
  expect(scheduler.hasUnsavedChanges).toBe(true);
  secondSave.resolve();
  await Promise.resolve();
  expect(scheduler.hasUnsavedChanges).toBe(false);
});
