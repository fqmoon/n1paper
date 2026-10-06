// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test } from 'vitest';
import * as storage from '../storage/browser-storage';
import { PaperWorkspace } from './paper-workspace';

function deletePaperDatabase(): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('n1paper');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Could not delete the n1paper database'));
    });
}

afterEach(deletePaperDatabase);

function createWorkspace(ids: string[], times: (Date | number)[]): PaperWorkspace {
    const takeId = () => {
        const id = ids.shift();
        if (id === undefined) throw new Error('Test Paper id not provided');
        return id;
    };
    const takeTime = () => {
        const time = times.shift();
        if (time === undefined) throw new Error('Test time not provided');
        return time;
    };
    return new PaperWorkspace({
        storage,
        createId: takeId,
        now: takeTime,
    });
}

test('initialize permits an empty workspace', async () => {
    const workspace = createWorkspace([], []);
    await expect(workspace.initialize()).resolves.toBeNull();
    await expect(workspace.listPapers()).resolves.toEqual([]);
    expect(workspace.getCurrentPaperId()).toBeNull();
});

test('createPaper uses injected values, compact local default name, and selects the paper', async () => {
    const date = new Date(2026, 7, 3, 9, 5);
    const workspace = createWorkspace(['paper-a'], [date]);
    const metadata = await workspace.createPaper(new Uint8Array([1]));

    expect(metadata).toEqual({
        id: 'paper-a',
        name: '20260803_0905',
        createdAt: date.getTime(),
        updatedAt: date.getTime(),
        sortAt: date.getTime(),
    });
    expect(workspace.getCurrentPaperId()).toBe('paper-a');
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: 'paper-a' });
});

test('listPapers sorts by sortAt and then id in descending order', async () => {
    const workspace = createWorkspace(['b', 'c', 'a'], [2, 1, 1]);
    await workspace.createPaper(new Uint8Array(), { name: 'B' });
    await workspace.createPaper(new Uint8Array(), { name: 'C' });
    await workspace.createPaper(new Uint8Array(), { name: 'A' });

    expect((await workspace.listPapers()).map(({ id }) => id)).toEqual(['b', 'c', 'a']);
});

test('listPapers uses createdAt when legacy metadata has no sortAt', async () => {
    const workspace = createWorkspace([], []);
    await storage.writeWorkspace((database) => Promise.all([
        database.addPaperMetadata({ id: 'a', name: 'A', createdAt: 1, updatedAt: 1 }),
        database.addPaperMetadata({ id: 'b', name: 'B', createdAt: 2, updatedAt: 2 }),
        database.addPaperMetadata({ id: 'c', name: 'C', createdAt: 2, updatedAt: 2 }),
    ]));

    expect((await workspace.listPapers()).map(({ id }) => id)).toEqual(['c', 'b', 'a']);
});

test('movePaperToTop changes only sortAt and persists the list order', async () => {
    const workspace = createWorkspace(['a', 'b', 'c'], [1, 2, 3, 4]);
    await workspace.createPaper(new Uint8Array(), { name: 'A' });
    await workspace.createPaper(new Uint8Array(), { name: 'B' });
    await workspace.createPaper(new Uint8Array(), { name: 'C' });
    const before = await storage.readWorkspace((database) => database.getPaperMetadata('a'));

    await expect(workspace.movePaperToTop('a')).resolves.toMatchObject({
        id: 'a',
        createdAt: 1,
        updatedAt: 1,
        sortAt: 4,
    });
    expect((await workspace.listPapers()).map(({ id }) => id)).toEqual(['a', 'c', 'b']);
    const after = await storage.readWorkspace((database) => database.getPaperMetadata('a'));
    expect(after).toMatchObject({ createdAt: before?.createdAt, updatedAt: before?.updatedAt, sortAt: 4 });

    const reloaded = createWorkspace([], []);
    await reloaded.initialize();
    expect((await reloaded.listPapers()).map(({ id }) => id)).toEqual(['a', 'c', 'b']);
});

test('save updates only the target paper and rename leaves its data unchanged', async () => {
    const workspace = createWorkspace(['a', 'b'], [1, 2, 3, 4]);
    await workspace.createPaper(new Uint8Array([1]), { name: 'A' });
    await workspace.createPaper(new Uint8Array([2]), { name: 'B' });
    await workspace.savePaper('a', new Uint8Array([3]));
    await workspace.renamePaper('a', 'Renamed');

    await expect(workspace.loadPaper('a')).resolves.toEqual(new Uint8Array([3]));
    await expect(workspace.loadPaper('b')).resolves.toEqual(new Uint8Array([2]));
    expect(await storage.readWorkspace((database) => database.getPaperMetadata('a'))).toMatchObject({ name: 'Renamed', updatedAt: 4 });
});

test('setCurrentPaper persists selection and rejects invalid selection', async () => {
    const workspace = createWorkspace(['a'], [1]);
    await workspace.createPaper(new Uint8Array());
    await expect(workspace.setCurrentPaper(null)).rejects.toThrow(/must have a current Paper/);
    await expect(workspace.setCurrentPaper('missing')).rejects.toThrow(/not found/);
});

test('initialize rejects a non-empty workspace without a valid current paper', async () => {
    const workspace = createWorkspace(['a'], [1]);
    await workspace.createPaper(new Uint8Array([1]));
    await storage.writeWorkspace((database) => database.putWorkspaceMetadata({ currentPaperId: null }));

    const reloaded = createWorkspace([], []);
    await expect(reloaded.initialize()).rejects.toThrow(/valid current Paper/);
});

test('loadPaper rejects incomplete paper data', async () => {
    const workspace = createWorkspace(['a'], [1]);
    await workspace.createPaper(new Uint8Array([1]));
    await storage.writeWorkspace((database) => database.deletePaperData('a'));

    await expect(workspace.loadPaper('a')).rejects.toThrow(/data not found/);
});

test('loadPaper rejects a missing paper data', async () => {
    const workspace = createWorkspace([], []);
    await expect(workspace.loadPaper('missing')).rejects.toThrow(/data not found/);
});

test('deleting current chooses next, otherwise previous, and finally null', async () => {
    const workspace = createWorkspace(['a', 'b', 'c'], [1, 2, 3]);
    await workspace.createPaper(new Uint8Array());
    await workspace.createPaper(new Uint8Array());
    await workspace.createPaper(new Uint8Array());

    await workspace.setCurrentPaper('b');
    await expect(workspace.deletePaper('b')).resolves.toBe('a');
    await expect(workspace.deletePaper('c')).resolves.toBe('a');
    await expect(workspace.deletePaper('a')).resolves.toBeNull();
    await expect(workspace.listPapers()).resolves.toEqual([]);
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: null });
});

test('deleting a non-current paper preserves current', async () => {
    const workspace = createWorkspace(['a', 'b'], [1, 2]);
    await workspace.createPaper(new Uint8Array());
    await workspace.createPaper(new Uint8Array());
    await workspace.setCurrentPaper('a');

    await expect(workspace.deletePaper('b')).resolves.toBe('a');
    expect(workspace.getCurrentPaperId()).toBe('a');
});

test('clear deletes multiple Papers before a new blank Paper is created', async () => {
    const createdAt = new Date(2026, 7, 3, 9, 5);
    const workspace = createWorkspace(['a', 'b', 'blank'], [1, 2, createdAt]);
    await workspace.createPaper(new Uint8Array([1]));
    await workspace.createPaper(new Uint8Array([2]));

    await workspace.clear();

    await expect(workspace.listPapers()).resolves.toEqual([]);
    expect(workspace.getCurrentPaperId()).toBeNull();
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: null });
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('a'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('b'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperData('a'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperData('b'))).resolves.toBeNull();

    const blankBytes = new Uint8Array();
    await expect(workspace.createPaper(blankBytes)).resolves.toEqual({
        id: 'blank',
        name: '20260803_0905',
        createdAt: createdAt.getTime(),
        updatedAt: createdAt.getTime(),
        sortAt: createdAt.getTime(),
    });
    await expect(workspace.listPapers()).resolves.toEqual([{
        id: 'blank',
        name: '20260803_0905',
        createdAt: createdAt.getTime(),
        updatedAt: createdAt.getTime(),
        sortAt: createdAt.getTime(),
    }]);
    expect(workspace.getCurrentPaperId()).toBe('blank');
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: 'blank' });
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('blank'))).resolves.toMatchObject({
        id: 'blank', name: '20260803_0905',
    });
    await expect(workspace.loadPaper('blank')).resolves.toEqual(blankBytes);
});

test('clear replaces a single Paper with a new blank Paper', async () => {
    const createdAt = new Date(2026, 7, 3, 9, 5);
    const workspace = createWorkspace(['old', 'blank'], [1, createdAt]);
    await workspace.createPaper(new Uint8Array([1]));

    await workspace.clear();
    await workspace.createPaper(new Uint8Array());

    await expect(storage.readWorkspace((database) => database.getPaperMetadata('old'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getPaperData('old'))).resolves.toBeNull();
    await expect(workspace.listPapers()).resolves.toHaveLength(1);
    expect(workspace.getCurrentPaperId()).toBe('blank');
    await expect(workspace.loadPaper('blank')).resolves.toEqual(new Uint8Array());
});


test('creating a copy preserves source data and persists an independent selected Paper', async () => {
    const workspace = createWorkspace(['source', 'copy'], [1, 2, 3]);
    await workspace.createPaper(new Uint8Array([1, 2, 3]), { name: 'Source' });
    await workspace.createPaper(await workspace.loadPaper('source'), { name: 'Source 副本' });
    const reloaded = createWorkspace([], []);
    await expect(reloaded.initialize()).resolves.toBe('copy');
    expect((await reloaded.listPapers()).map(({ id }) => id)).toEqual(['copy', 'source']);
    expect((await reloaded.listPapers())[0]).toMatchObject({
        name: 'Source 副本', createdAt: 2, updatedAt: 2, sortAt: 2,
    });
    await workspace.savePaper('copy', new Uint8Array([9]));
    await expect(reloaded.loadPaper('source')).resolves.toEqual(new Uint8Array([1, 2, 3]));
    await expect(reloaded.loadPaper('copy')).resolves.toEqual(new Uint8Array([9]));
});

test('failed copy transaction leaves no metadata and preserves selection', async () => {
    const workspace = createWorkspace(['source', 'copy'], [1, 2]);
    await workspace.createPaper(new Uint8Array([1]), { name: 'Source' });
    // Force the data insertion to fail after the new metadata insertion succeeds.
    await storage.writeWorkspace((database) => database.addPaperData('copy', new Uint8Array([7])));
    await expect(workspace.createPaper(await workspace.loadPaper('source'), { name: 'Source 副本' })).rejects.toThrow();
    expect(workspace.getCurrentPaperId()).toBe('source');
    await expect(storage.readWorkspace((database) => database.getPaperMetadata('copy'))).resolves.toBeNull();
    await expect(storage.readWorkspace((database) => database.getWorkspaceMetadata())).resolves.toEqual({ currentPaperId: 'source' });
    await expect(workspace.loadPaper('source')).resolves.toEqual(new Uint8Array([1]));
    await expect(workspace.loadPaper('copy')).resolves.toEqual(new Uint8Array([7]));
});
