// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test } from 'vitest';
import * as storage from './browser-storage';

function deletePaperDatabase(): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('n1paper');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Could not delete the n1paper database'));
    });
}

function createPaperDatabase(version: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('n1paper', version);
        request.onsuccess = () => {
            request.result.close();
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

function readPaperDatabaseVersion(): Promise<number> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('n1paper');
        request.onsuccess = () => {
            const { version } = request.result;
            request.result.close();
            resolve(version);
        };
        request.onerror = () => reject(request.error);
    });
}

afterEach(deletePaperDatabase);

test('creates schema version 3 for a new database', async () => {
    await expect(storage.readWorkspace((database) => database.countPaperMetadata())).resolves.toBe(0);
    await expect(readPaperDatabaseVersion()).resolves.toBe(3);
});

test('dumps every Workspace store, including empty stores', async () => {
    await storage.writeWorkspace((database) => database.putWorkspaceMetadata({ currentPaperId: null }));

    await expect(storage.dumpWorkspace()).resolves.toMatchObject({
        version: 3,
        stores: [
            { name: 'paper-data', records: [] },
            { name: 'paper-metadata', records: [] },
            { name: 'shader-templates', records: [] },
            { name: 'workspace', records: [{ key: 'metadata', value: { currentPaperId: null } }] },
        ],
    });
});

test('rejects schema version 1 without upgrading it', async () => {
    await createPaperDatabase(1);

    await expect(storage.readWorkspace(() => undefined)).rejects.toThrow(
        'IndexedDB schema version 1 is not supported; expected 3',
    );
    await expect(readPaperDatabaseVersion()).resolves.toBe(1);
});

test('migrates schema version 2 by adding the template store', async () => {
    await createPaperDatabase(2);

    await expect(storage.readWorkspace((database) => database.getShaderTemplates())).resolves.toEqual([]);
    await expect(readPaperDatabaseVersion()).resolves.toBe(3);
});

test('rejects a database newer than schema version 3', async () => {
    await createPaperDatabase(4);

    await expect(storage.readWorkspace(() => undefined)).rejects.toMatchObject({ name: 'VersionError' });
    await expect(readPaperDatabaseVersion()).resolves.toBe(4);
});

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
    expect(new Uint8Array(data!)).toEqual(new Uint8Array([1, 2, 3]));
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
    await expect(storage.readWorkspace(async (database) => {
        const data = await database.getPaperData('a');
        if (data === null) throw new Error('Test Paper data not found');
        return new Uint8Array(data);
    })).resolves.toEqual(new Uint8Array([2]));

    await storage.writeWorkspace((database) => Promise.all([
        database.deletePaperMetadata('a'),
        database.deletePaperData('a'),
        database.putWorkspaceMetadata({ currentPaperId: null }),
    ]));
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperData('a'))).resolves.toBeNull();
});

test('stores only copied user shader templates and reloads them', async () => {
    const template = {
        uuid: '00000000-0000-4000-8000-000000000010',
        name: '  Pencil  ',
        shaderSource: '@vertex fn vertex() {}',
        shaderApiVersion: 2,
    };
    await storage.saveShaderTemplates([template]);
    template.name = 'mutated';

    await expect(storage.loadShaderTemplates()).resolves.toEqual([{
        ...template,
        name: 'Pencil',
    }]);
    const loaded = await storage.loadShaderTemplates();
    Object.assign(loaded[0], { name: 'changed outside storage' });
    await expect(storage.loadShaderTemplates()).resolves.toEqual([{
        ...template,
        name: 'Pencil',
    }]);
});

test('rejects persisted system templates and invalid template collections', async () => {
    await expect(storage.saveShaderTemplates([{
        uuid: '00000000-0000-4000-8000-000000000001',
        name: 'System',
        shaderSource: 'source',
        shaderApiVersion: 2,
    }])).rejects.toThrow(/cannot be persisted/);
    await expect(storage.saveShaderTemplates([{
        uuid: '00000000-0000-4000-8000-000000000010',
        name: ' ',
        shaderSource: 'source',
        shaderApiVersion: 2,
    }])).rejects.toThrow(/name/);
});

test('paper byte writes reject values other than Uint8Array', async () => {
    await expect(storage.writeWorkspace((database) =>
        // @ts-expect-error Verify runtime validation at the persistence boundary.
        database.addPaperData('a', new ArrayBuffer(1)))).rejects.toThrow(/Uint8Array/);
});

test('metadata writes reject invalid values', async () => {
    await expect(storage.writeWorkspace((database) => database.addPaperMetadata(
        { id: '', name: 'Invalid', createdAt: 1, updatedAt: 1 },
    ))).rejects.toThrow(/non-empty string/);
    await expect(storage.writeWorkspace((database) => database.addPaperMetadata(
        { id: 'a', name: 'Invalid', createdAt: 1, updatedAt: 1, sortAt: Number.NaN },
    ))).rejects.toThrow(/sort timestamp/);
    await expect(storage.writeWorkspace((database) =>
        // @ts-expect-error Verify runtime validation for persisted workspace data.
        database.putWorkspaceMetadata({ currentPaperId: 1 }))).rejects.toThrow(/currentPaperId/);
});
