// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { readStorageStatus, requestPersistentStorage } from './persistent-storage';

afterEach(() => {
    vi.restoreAllMocks();
});

function stubStorage(storage: Partial<StorageManager> | undefined): void {
    vi.spyOn(navigator, 'storage', 'get').mockReturnValue(storage as StorageManager);
}

test('reports unsupported when the browser has no persist request', async () => {
    stubStorage({});

    await expect(requestPersistentStorage()).resolves.toBe('unsupported');
});

test('reports unsupported when the browser has no storage manager', async () => {
    stubStorage(undefined);

    await expect(requestPersistentStorage()).resolves.toBe('unsupported');
});

test('reports granted when the browser already granted persistence', async () => {
    const persist = vi.fn(async () => false);
    stubStorage({ persisted: async () => true, persist });

    await expect(requestPersistentStorage()).resolves.toBe('granted');
    expect(persist).not.toHaveBeenCalled();
});

test('reports granted when the browser accepts the request', async () => {
    stubStorage({ persisted: async () => false, persist: async () => true });

    await expect(requestPersistentStorage()).resolves.toBe('granted');
});

test('asks anyway when the browser cannot report an existing grant', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persist });

    await expect(requestPersistentStorage()).resolves.toBe('granted');
    expect(persist).toHaveBeenCalled();
});

test('reports denied instead of throwing when the persisted check fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubStorage({ persisted: async () => { throw new Error('blocked'); }, persist: async () => true });

    await expect(requestPersistentStorage()).resolves.toBe('denied');
    expect(warn).toHaveBeenCalled();
});

test('reports denied when the browser refuses the request', async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });

    await expect(requestPersistentStorage()).resolves.toBe('denied');
});

test('reports denied instead of throwing when the request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubStorage({ persisted: async () => false, persist: async () => { throw new Error('blocked'); } });

    await expect(requestPersistentStorage()).resolves.toBe('denied');
    expect(warn).toHaveBeenCalled();
});

test('reads the current grant and usage without asking again', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({
        persisted: async () => true,
        persist,
        estimate: async () => ({ usage: 2048, quota: 4096 }),
    });

    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'granted', usage: 2048 });
    expect(persist).not.toHaveBeenCalled();
});

test('reads a refused grant together with the usage', async () => {
    stubStorage({
        persisted: async () => false,
        persist: async () => false,
        estimate: async () => ({ usage: 0 }),
    });

    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'denied', usage: 0 });
});

test('reads unsupported along with whatever usage the browser still estimates', async () => {
    stubStorage({ estimate: async () => ({ usage: 512 }) });

    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'unsupported', usage: 512 });
});

test('reads missing or failing usage as null', async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });
    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'denied', usage: null });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubStorage({ persisted: async () => false, persist: async () => false, estimate: async () => { throw new Error('blocked'); } });
    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'denied', usage: null });
    expect(warn).toHaveBeenCalled();
});

test('reads a failing state check as denied instead of throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubStorage({ persisted: async () => { throw new Error('blocked'); }, persist: async () => false });

    await expect(readStorageStatus()).resolves.toEqual({ persistence: 'denied', usage: null });
    expect(warn).toHaveBeenCalled();
});
