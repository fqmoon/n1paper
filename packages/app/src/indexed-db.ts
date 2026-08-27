// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

function requestPromise<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export interface StoreDumpRecord {
    key: IDBValidKey;
    value: unknown;
}

export interface StoreDump {
    name: string;
    records: StoreDumpRecord[];
}

export interface DatabaseDump {
    version: number;
    stores: StoreDump[];
}

function cursorRecords(store: IDBObjectStore): Promise<StoreDumpRecord[]> {
    return new Promise((resolve, reject) => {
        const records: StoreDumpRecord[] = [];
        const request = store.openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const cursor = request.result;
            if (cursor === null) {
                resolve(records);
                return;
            }
            records.push({ key: cursor.primaryKey, value: cursor.value });
            cursor.continue();
        };
    });
}

export class TransactionAccess {
    readonly #transaction: IDBTransaction;

    constructor(transaction: IDBTransaction) {
        this.#transaction = transaction;
    }

    get<T = unknown>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
        return requestPromise(this.#transaction.objectStore(storeName).get(key));
    }

    getAll<T = unknown>(storeName: string): Promise<T[]> {
        return requestPromise(this.#transaction.objectStore(storeName).getAll());
    }

    count(storeName: string): Promise<number> {
        return requestPromise(this.#transaction.objectStore(storeName).count());
    }

    add(storeName: string, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> {
        return requestPromise(this.#transaction.objectStore(storeName).add(value, key));
    }

    put(storeName: string, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> {
        return requestPromise(this.#transaction.objectStore(storeName).put(value, key));
    }

    delete(storeName: string, key: IDBValidKey): Promise<undefined> {
        return requestPromise(this.#transaction.objectStore(storeName).delete(key));
    }
}

interface IndexedDatabaseOptions {
    name: string;
    version: number;
    upgrade: (database: IDBDatabase, transaction: IDBTransaction, oldVersion: number) => void;
}

export interface IndexedDatabase {
    read<T>(storeNames: string[], operation: (transaction: TransactionAccess) => T | Promise<T>): Promise<T>;
    write<T>(storeNames: string[], operation: (transaction: TransactionAccess) => T | Promise<T>): Promise<T>;
    dumpDatabase(): Promise<DatabaseDump>;
}

export function createIndexedDatabase({ name, version, upgrade }: IndexedDatabaseOptions): IndexedDatabase {
    function open(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(name, version);
            let upgradeError: unknown = null;

            request.onupgradeneeded = (event) => {
                try {
                    if (request.transaction === null) throw new Error('IndexedDB upgrade transaction is unavailable');
                    upgrade(request.result, request.transaction, event.oldVersion);
                } catch (error) {
                    upgradeError = error;
                    request.transaction?.abort();
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(upgradeError ?? request.error);
        });
    }

    async function run<T>(
        storeNames: string[],
        mode: IDBTransactionMode,
        operation: (transaction: TransactionAccess) => T | Promise<T>,
    ): Promise<T> {
        const database = await open();

        try {
            const transaction = database.transaction(storeNames, mode);
            const completion = new Promise<void>((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
                transaction.onerror = () => reject(transaction.error);
            });
            let operationResult: Promise<T>;

            try {
                operationResult = Promise.resolve(operation(new TransactionAccess(transaction)));
            } catch (error) {
                operationResult = Promise.reject(error);
            }

            operationResult.catch(() => {
                try {
                    transaction.abort();
                } catch {
                    // The transaction may already have completed before an external async failure.
                }
            });
            const [result] = await Promise.all([operationResult, completion]);
            return result;
        } finally {
            database.close();
        }
    }

    async function dumpDatabase(): Promise<DatabaseDump> {
        const database = await open();
        try {
            const storeNames = [...database.objectStoreNames];
            const transaction = database.transaction(storeNames, 'readonly');
            const completion = new Promise<void>((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
                transaction.onerror = () => reject(transaction.error);
            });
            const stores = await Promise.all(storeNames.map(async (name) => ({
                name,
                records: await cursorRecords(transaction.objectStore(name)),
            })));
            await completion;
            return { version: database.version, stores };
        } finally {
            database.close();
        }
    }

    return {
        read: (storeNames, operation) => run(storeNames, 'readonly', operation),
        write: (storeNames, operation) => run(storeNames, 'readwrite', operation),
        dumpDatabase,
    };
}
