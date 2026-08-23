// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

function requestPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

class TransactionAccess {
    #transaction;

    constructor(transaction) {
        this.#transaction = transaction;
    }

    get(storeName, key) {
        return requestPromise(this.#transaction.objectStore(storeName).get(key));
    }

    getAll(storeName) {
        return requestPromise(this.#transaction.objectStore(storeName).getAll());
    }

    count(storeName) {
        return requestPromise(this.#transaction.objectStore(storeName).count());
    }

    add(storeName, value, key) {
        return requestPromise(this.#transaction.objectStore(storeName).add(value, key));
    }

    put(storeName, value, key) {
        return requestPromise(this.#transaction.objectStore(storeName).put(value, key));
    }

    delete(storeName, key) {
        return requestPromise(this.#transaction.objectStore(storeName).delete(key));
    }
}

export function createIndexedDatabase({ name, version, upgrade }) {
    function open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(name, version);
            let upgradeError = null;

            request.onupgradeneeded = (event) => {
                try {
                    upgrade(request.result, request.transaction, event.oldVersion);
                } catch (error) {
                    upgradeError = error;
                    request.transaction.abort();
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(upgradeError ?? request.error);
        });
    }

    async function run(storeNames, mode, operation) {
        const database = await open();

        try {
            const transaction = database.transaction(storeNames, mode);
            const completion = new Promise((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
                transaction.onerror = () => reject(transaction.error);
            });
            let operationResult;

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

    return {
        read: (storeNames, operation) => run(storeNames, 'readonly', operation),
        write: (storeNames, operation) => run(storeNames, 'readwrite', operation),
    };
}
