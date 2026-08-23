// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createIndexedDatabase } from './indexed-db.js';

const DATABASE_NAME = 'n1paper';
const DATABASE_VERSION = 2;
const PAPER_METADATA_STORE = 'paper-metadata';
const PAPER_DATA_STORE = 'paper-data';
const WORKSPACE_STORE = 'workspace';
const WORKSPACE_METADATA_KEY = 'metadata';
const STORE_NAMES = [PAPER_METADATA_STORE, PAPER_DATA_STORE, WORKSPACE_STORE];

const database = createIndexedDatabase({
    name: DATABASE_NAME,
    version: DATABASE_VERSION,
    upgrade(result, _transaction, oldVersion) {
        if (oldVersion > 0 && oldVersion < DATABASE_VERSION) {
            throw new Error(`IndexedDB schema version ${oldVersion} is not supported; expected ${DATABASE_VERSION}`);
        }
        for (const storeName of STORE_NAMES) {
            result.createObjectStore(storeName);
        }
    },
});

function copyBytesToArrayBuffer(bytes) {
    if (!(bytes instanceof Uint8Array)) {
        throw new TypeError('bytes must be a Uint8Array');
    }
    return bytes.slice().buffer;
}

function validatePaperMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') throw new TypeError('Paper metadata must be an object');
    if (typeof metadata.id !== 'string' || metadata.id.length === 0) throw new TypeError('Paper id must be a non-empty string');
    if (typeof metadata.name !== 'string') throw new TypeError('Paper name must be a string');
    if (!Number.isFinite(metadata.createdAt) || !Number.isFinite(metadata.updatedAt)) {
        throw new TypeError('Paper timestamps must be finite numbers');
    }
}

function validateWorkspaceMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') throw new TypeError('Workspace metadata must be an object');
    if (metadata.currentPaperId !== null && (typeof metadata.currentPaperId !== 'string' || metadata.currentPaperId.length === 0)) {
        throw new TypeError('currentPaperId must be null or a non-empty string');
    }
}

function createWorkspaceAccess(transaction) {
    return {
        async listPaperMetadata() {
            const papers = await transaction.getAll(PAPER_METADATA_STORE);
            papers.forEach(validatePaperMetadata);
            return papers;
        },
        async getPaperMetadata(id) {
            const metadata = (await transaction.get(PAPER_METADATA_STORE, id)) ?? null;
            if (metadata !== null) validatePaperMetadata(metadata);
            return metadata;
        },
        countPaperMetadata() {
            return transaction.count(PAPER_METADATA_STORE);
        },
        async getPaperData(id) {
            const data = await transaction.get(PAPER_DATA_STORE, id);
            if (data === undefined) return null;
            if (!(data instanceof ArrayBuffer)) {
                throw new TypeError('Stored PAPER data must be an ArrayBuffer');
            }
            return data;
        },
        async getWorkspaceMetadata() {
            const metadata = (await transaction.get(WORKSPACE_STORE, WORKSPACE_METADATA_KEY)) ?? null;
            if (metadata !== null) validateWorkspaceMetadata(metadata);
            return metadata;
        },
        addPaperMetadata(metadata) {
            validatePaperMetadata(metadata);
            return transaction.add(PAPER_METADATA_STORE, metadata, metadata.id);
        },
        putPaperMetadata(metadata) {
            validatePaperMetadata(metadata);
            return transaction.put(PAPER_METADATA_STORE, metadata, metadata.id);
        },
        deletePaperMetadata(id) {
            return transaction.delete(PAPER_METADATA_STORE, id);
        },
        addPaperData(id, bytes) {
            return transaction.add(PAPER_DATA_STORE, copyBytesToArrayBuffer(bytes), id);
        },
        putPaperData(id, bytes) {
            return transaction.put(PAPER_DATA_STORE, copyBytesToArrayBuffer(bytes), id);
        },
        deletePaperData(id) {
            return transaction.delete(PAPER_DATA_STORE, id);
        },
        putWorkspaceMetadata(metadata) {
            validateWorkspaceMetadata(metadata);
            return transaction.put(WORKSPACE_STORE, metadata, WORKSPACE_METADATA_KEY);
        },
    };
}

export function readWorkspace(operation) {
    return database.read(STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}

export function writeWorkspace(operation) {
    return database.write(STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}
