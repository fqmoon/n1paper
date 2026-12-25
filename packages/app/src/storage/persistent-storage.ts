// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type PersistentStorageStatus = 'granted' | 'denied' | 'unsupported';

/**
 * Asks the browser to keep the local database because the Workspace only lives
 * in IndexedDB: without it, browsers may evict the data when storage runs low.
 *
 * Never rejects: the request is a hint the browser is free to refuse, and a
 * refusal or an unsupported browser must not block startup or touch data.
 */
export async function requestPersistentStorage(): Promise<PersistentStorageStatus> {
    try {
        if (typeof navigator === 'undefined') return 'unsupported';
        const storage = navigator.storage;
        if (!storage || typeof storage.persist !== 'function') return 'unsupported';
        if (typeof storage.persisted === 'function' && await storage.persisted()) return 'granted';
        return (await storage.persist()) ? 'granted' : 'denied';
    } catch (error) {
        console.warn('Persistent storage request failed', error);
        return 'denied';
    }
}
