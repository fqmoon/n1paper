// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test } from 'vitest';
import * as storage from './browser-storage.js';

function deletePaperDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('n1paper');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Could not delete the n1paper database'));
    });
}

afterEach(deletePaperDatabase);

test('workspace access reads only the requested data', async () => {
    const metadata = { id: 'a', name: 'A', createdAt: 1, updatedAt: 1 };
    await storage.writeWorkspace((database) => Promise.all([
        database.putPaperMetadata(metadata),
        database.putWorkspaceMetadata({ currentPaperId: 'a' }),
    ]));

    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toEqual(metadata);
    await expect(storage.readWorkspace((database) => database.listPaperMetadata())).resolves.toEqual([metadata]);
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: 'a' });
    await expect(storage.readWorkspace((database) => database.getPaperData('a'))).resolves.toBeNull();
});

test('one workspace transaction stores and reads metadata, exact view bytes, and workspace', async () => {
    const source = new Uint8Array([9, 1, 2, 3, 8]);
    const metadata = { id: 'a', name: 'A', createdAt: 1, updatedAt: 1 };
    await storage.writeWorkspace((database) => Promise.all([
        database.addPaperMetadata(metadata),
        database.addPaperData('a', source.subarray(1, 4)),
        database.putWorkspaceMetadata({ currentPaperId: 'a' }),
    ]));

    const [storedMetadata, data, workspaceMetadata] = await storage.readWorkspace((database) => Promise.all([
        database.getPaperMetadata('a'),
        database.getPaperData('a'),
        database.getWorkspaceMetadata(),
    ]));
    expect(storedMetadata).toEqual(metadata);
    expect(new Uint8Array(data)).toEqual(new Uint8Array([1, 2, 3]));
    expect(workspaceMetadata).toEqual({ currentPaperId: 'a' });
});

test('workspace write transaction rolls back all stores on failure', async () => {
    const metadata = { id: 'a', name: 'A', createdAt: 1, updatedAt: 1 };
    await expect(storage.writeWorkspace(async (database) => {
        await database.addPaperMetadata(metadata);
        await database.addPaperMetadata(metadata);
    })).rejects.toBeTruthy();

    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toBeNull();
});

test('workspace access updates and deletes related records in one transaction', async () => {
    const initial = { id: 'a', name: 'A', createdAt: 1, updatedAt: 1 };
    await storage.writeWorkspace((database) => Promise.all([
        database.addPaperMetadata(initial),
        database.addPaperData('a', new Uint8Array([1])),
        database.putWorkspaceMetadata({ currentPaperId: 'a' }),
    ]));
    const updated = { ...initial, updatedAt: 2 };
    await storage.writeWorkspace((database) => Promise.all([
        database.putPaperMetadata(updated),
        database.putPaperData('a', new Uint8Array([2])),
    ]));

    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toEqual(updated);
    await expect(storage.readWorkspace(async (database) => new Uint8Array(await database.getPaperData('a')))).resolves.toEqual(new Uint8Array([2]));

    await storage.writeWorkspace((database) => Promise.all([
        database.deletePaperMetadata('a'),
        database.deletePaperData('a'),
        database.putWorkspaceMetadata({ currentPaperId: null }),
    ]));
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperData('a'))).resolves.toBeNull();
});

test('paper byte writes reject values other than Uint8Array', async () => {
    await expect(storage.writeWorkspace((database) =>
        database.addPaperData('a', new ArrayBuffer(1)))).rejects.toThrow(/Uint8Array/);
});

test('metadata writes reject invalid values', async () => {
    await expect(storage.writeWorkspace((database) => database.addPaperMetadata(
        { id: '', name: 'Invalid', createdAt: 1, updatedAt: 1 },
    ))).rejects.toThrow(/non-empty string/);
    await expect(storage.writeWorkspace((database) =>
        database.putWorkspaceMetadata({ currentPaperId: 1 }))).rejects.toThrow(/currentPaperId/);
});
