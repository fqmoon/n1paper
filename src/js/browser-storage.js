// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

const DATABASE_NAME = 'n1paper';
const DATABASE_VERSION = 1;
const STORE_NAME = 'papers';
const CURRENT_PAPER_KEY = 'current';

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function copyBytesToArrayBuffer(bytes) {
    if (!(bytes instanceof Uint8Array)) {
        throw new TypeError('bytes must be a Uint8Array');
    }
    return bytes.slice().buffer;
}

/** Save the current PAPER file bytes in the browser. */
export async function savePaperBytes(bytes) {
    const buffer = copyBytesToArrayBuffer(bytes);
    const database = await openDatabase();

    try {
        await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readwrite');
            transaction.objectStore(STORE_NAME).put(buffer, CURRENT_PAPER_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
            transaction.onerror = () => reject(transaction.error);
        });
    } finally {
        database.close();
    }
}

/** Load the current PAPER file bytes from the browser, or null if none exist. */
export async function loadPaperBytes() {
    const database = await openDatabase();

    try {
        return await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readonly');
            const request = transaction.objectStore(STORE_NAME).get(CURRENT_PAPER_KEY);
            request.onsuccess = () => {
                if (request.result === undefined) {
                    resolve(null);
                    return;
                }
                if (!(request.result instanceof ArrayBuffer)) {
                    reject(new TypeError('Stored PAPER data must be an ArrayBuffer'));
                    return;
                }
                resolve(new Uint8Array(request.result));
            };
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error);
            transaction.onerror = () => reject(transaction.error);
        });
    } finally {
        database.close();
    }
}
