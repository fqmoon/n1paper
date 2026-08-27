// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { createIndexedDatabase } from './indexed-db';

const DATABASE_NAME = 'n1paper-indexed-db-test';

function deleteDatabase(): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(DATABASE_NAME);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Could not delete IndexedDB test database'));
    });
}

afterEach(async () => {
    vi.restoreAllMocks();
    await deleteDatabase();
});

function createDatabase() {
    return createIndexedDatabase({
        name: DATABASE_NAME,
        version: 1,
        upgrade(database) {
            database.createObjectStore('first');
            database.createObjectStore('second');
        },
    });
}

test('reads only requests made within one transaction', async () => {
    const database = createDatabase();
    await database.write(['first', 'second'], (transaction) => Promise.all([
        transaction.put('first', 'A', 'a'),
        transaction.put('second', 'B', 'b'),
    ]));

    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    await expect(database.read(['first', 'second'], (transaction) =>
        transaction.get('second', 'b'))).resolves.toBe('B');
    expect(get).toHaveBeenCalledTimes(1);
    expect((get.mock.contexts[0] as IDBObjectStore).name).toBe('second');
});

test('supports read-modify-write in one transaction', async () => {
    const database = createDatabase();
    await database.write(['first'], (transaction) => transaction.put('first', 1, 'value'));

    await database.write(['first'], async (transaction) => {
        const value = await transaction.get<number>('first', 'value');
        if (value === undefined) throw new Error('Test value not found');
        await transaction.put('first', value + 1, 'value');
    });

    await expect(database.read(['first'], (transaction) =>
        transaction.get('first', 'value'))).resolves.toBe(2);
});

test('dumps every object store with each cursor primary key and value', async () => {
    const database = createDatabase();
    await database.write(['first', 'second'], (transaction) => Promise.all([
        transaction.put('first', { value: 1 }, 'one'),
        transaction.put('second', new Uint8Array([2]).buffer, 'two'),
    ]));

    const dump = await database.dumpDatabase();

    expect(dump.version).toBe(1);
    expect(dump.stores).toEqual([
        { name: 'first', records: [{ key: 'one', value: { value: 1 } }] },
        { name: 'second', records: [{ key: 'two', value: new Uint8Array([2]).buffer }] },
    ]);
});

test('aborts all writes when the operation fails', async () => {
    const database = createDatabase();
    await expect(database.write(['first'], async (transaction) => {
        await transaction.put('first', 'written', 'value');
        throw new Error('stop');
    })).rejects.toThrow('stop');

    await expect(database.read(['first'], (transaction) =>
        transaction.get('first', 'value'))).resolves.toBeUndefined();
});
