// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test } from 'vitest';
import { loadPaperBytes, savePaperBytes } from './browser-storage.js';

function deletePaperDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('n1paper');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Could not delete the n1paper database'));
    });
}

afterEach(async () => {
    await deletePaperDatabase();
});

test('loadPaperBytes returns null when no PAPER has been saved', async () => {
    await expect(loadPaperBytes()).resolves.toBeNull();
});

test('savePaperBytes round-trips exactly the Uint8Array view bytes', async () => {
    const source = new Uint8Array([9, 1, 2, 3, 8]);
    const bytes = source.subarray(1, 4);

    await savePaperBytes(bytes);

    await expect(loadPaperBytes()).resolves.toEqual(new Uint8Array([1, 2, 3]));
});

test('savePaperBytes rejects values other than Uint8Array', async () => {
    await expect(savePaperBytes(new ArrayBuffer(3))).rejects.toThrow(/Uint8Array/);
});
