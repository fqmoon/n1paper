// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type PersistentStorageStatus = 'granted' | 'denied' | 'unsupported';

export interface StorageStatus {
    persistence: PersistentStorageStatus;
    /** Bytes this origin currently stores, or null when the browser cannot estimate it. */
    usage: number | null;
}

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

/**
 * Reads the state the browser is in right now for display, rather than trusting
 * an earlier answer: a grant can be revoked outside the App. Anything the
 * browser cannot report reads as unsupported or null, never as a guess.
 */
export async function readStorageStatus(): Promise<StorageStatus> {
    if (typeof navigator === 'undefined') return { persistence: 'unsupported', usage: null };
    const storage = navigator.storage;
    const usage = await readStorageUsage(storage);
    if (!storage || typeof storage.persist !== 'function') return { persistence: 'unsupported', usage };
    try {
        const granted = typeof storage.persisted === 'function' && await storage.persisted();
        return { persistence: granted ? 'granted' : 'denied', usage };
    } catch (error) {
        console.warn('Reading persistent storage state failed', error);
        return { persistence: 'denied', usage };
    }
}

async function readStorageUsage(storage: StorageManager | undefined): Promise<number | null> {
    if (!storage || typeof storage.estimate !== 'function') return null;
    try {
        const { usage } = await storage.estimate();
        return typeof usage === 'number' && Number.isFinite(usage) ? usage : null;
    } catch (error) {
        console.warn('Reading storage usage failed', error);
        return null;
    }
}
