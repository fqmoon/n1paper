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
    const exportPaperFile = vi.fn(() => new Uint8Array([7]));
    const savePaperBytes = vi.fn(async () => {});
    const scheduler = new AutosaveScheduler({ exportPaperFile, savePaperBytes, showError: vi.fn() });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(2999);
    expect(savePaperBytes).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(exportPaperFile).toHaveBeenCalledTimes(1);
    expect(savePaperBytes).toHaveBeenCalledWith(new Uint8Array([7]));
});

test('a change during a save is written after a new debounce without concurrent writes', async () => {
    vi.useFakeTimers();
    const firstSave = deferred();
    const savePaperBytes = vi.fn()
        .mockImplementationOnce(() => firstSave.promise)
        .mockResolvedValueOnce(undefined);
    const scheduler = new AutosaveScheduler({
        exportPaperFile: vi.fn(() => new Uint8Array([1])),
        savePaperBytes,
        showError: vi.fn(),
    });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    expect(savePaperBytes).toHaveBeenCalledTimes(1);

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    expect(savePaperBytes).toHaveBeenCalledTimes(1);

    firstSave.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2999);
    expect(savePaperBytes).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(savePaperBytes).toHaveBeenCalledTimes(2);
});

test('manual save shares the write channel and runs immediately after an active autosave', async () => {
    vi.useFakeTimers();
    const firstSave = deferred();
    const savePaperBytes = vi.fn()
        .mockImplementationOnce(() => firstSave.promise)
        .mockResolvedValueOnce(undefined);
    const scheduler = new AutosaveScheduler({
        exportPaperFile: vi.fn(() => new Uint8Array([1])),
        savePaperBytes,
        showError: vi.fn(),
    });

    scheduler.requestAutoSave();
    await vi.advanceTimersByTimeAsync(3000);
    const manualSave = scheduler.requestManualSave();
    expect(savePaperBytes).toHaveBeenCalledTimes(1);

    firstSave.resolve();
    await manualSave;
    expect(savePaperBytes).toHaveBeenCalledTimes(2);
});
