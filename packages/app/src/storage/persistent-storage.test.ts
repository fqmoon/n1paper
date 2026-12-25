// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { requestPersistentStorage } from './persistent-storage';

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
