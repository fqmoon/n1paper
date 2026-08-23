// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { AutosaveScheduler } from './autosave-scheduler.js';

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

test('manual save shares the write channel and runs immediately after an active autosave', async () => {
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
    const manualSave = scheduler.requestManualSave();
    expect(saveCurrentPaper).toHaveBeenCalledTimes(1);

    firstSave.resolve();
    await manualSave;
    expect(saveCurrentPaper).toHaveBeenCalledTimes(2);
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

test('flush is a no-op without a pending or running save', async () => {
    const saveCurrentPaper = vi.fn(async () => {});
    const scheduler = new AutosaveScheduler({ saveCurrentPaper, showError: vi.fn() });

    await scheduler.flush();

    expect(saveCurrentPaper).not.toHaveBeenCalled();
});
