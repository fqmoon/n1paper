// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { parseShaderTemplateCollection, isReservedSystemShaderTemplateUuid, type ShaderTemplate } from '../templates/shader-template';
import { createIndexedDatabase, type DatabaseDump, type TransactionAccess } from './indexed-db';

const DATABASE_NAME = 'n1paper';
const DATABASE_VERSION = 3;
const PAPER_METADATA_STORE = 'paper-metadata';
const PAPER_DATA_STORE = 'paper-data';
const WORKSPACE_STORE = 'workspace';
const SHADER_TEMPLATE_STORE = 'shader-templates';
const SHADER_TEMPLATES_KEY = 'templates';
const WORKSPACE_METADATA_KEY = 'metadata';
const STORE_NAMES = [PAPER_METADATA_STORE, PAPER_DATA_STORE, WORKSPACE_STORE, SHADER_TEMPLATE_STORE];

export interface PaperMetadata {
    id: string;
    name: string;
    createdAt: number;
    updatedAt: number;
    sortAt?: number;
}

export interface WorkspaceMetadata {
    currentPaperId: string | null;
}

export interface ShaderTemplateStorageAccess {
    getShaderTemplates(): Promise<ShaderTemplate[]>;
    putShaderTemplates(templates: readonly ShaderTemplate[]): Promise<IDBValidKey>;
    /** Aliases for callers that use the user-catalogue terminology. */
    getUserShaderTemplates(): Promise<ShaderTemplate[]>;
    putUserShaderTemplates(templates: readonly ShaderTemplate[]): Promise<IDBValidKey>;
}

export interface ShaderTemplateStorage {
    loadShaderTemplates(): Promise<ShaderTemplate[]>;
    saveShaderTemplates(templates: readonly ShaderTemplate[]): Promise<void>;
}

export interface WorkspaceStorageAccess extends ShaderTemplateStorageAccess {
    listPaperMetadata(): Promise<PaperMetadata[]>;
    getPaperMetadata(id: string): Promise<PaperMetadata | null>;
    countPaperMetadata(): Promise<number>;
    getPaperData(id: string): Promise<ArrayBuffer | null>;
    getWorkspaceMetadata(): Promise<WorkspaceMetadata | null>;
    addPaperMetadata(metadata: PaperMetadata): Promise<IDBValidKey>;
    putPaperMetadata(metadata: PaperMetadata): Promise<IDBValidKey>;
    deletePaperMetadata(id: string): Promise<undefined>;
    addPaperData(id: string, bytes: Uint8Array): Promise<IDBValidKey>;
    putPaperData(id: string, bytes: Uint8Array): Promise<IDBValidKey>;
    deletePaperData(id: string): Promise<undefined>;
    putWorkspaceMetadata(metadata: WorkspaceMetadata): Promise<IDBValidKey>;
}

export interface PaperStorage {
    readWorkspace<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T): Promise<T>;
    writeWorkspace<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T): Promise<T>;
}

const database = createIndexedDatabase({
    name: DATABASE_NAME,
    version: DATABASE_VERSION,
    upgrade(result, _transaction, oldVersion) {
        // Version 1 was never a supported Workspace schema. Version 2 is
        // migrated by adding the independent template store below.
        if (oldVersion > 0 && oldVersion < 2) {
            throw new Error(`IndexedDB schema version ${oldVersion} is not supported; expected ${DATABASE_VERSION}`);
        }
        for (const storeName of STORE_NAMES) {
            if (!result.objectStoreNames.contains(storeName)) result.createObjectStore(storeName);
        }
    },
});

function copyBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    if (!(bytes instanceof Uint8Array)) throw new TypeError('bytes must be a Uint8Array');
    return bytes.slice().buffer as ArrayBuffer;
}

function validatePaperMetadata(metadata: unknown): asserts metadata is PaperMetadata {
    if (!metadata || typeof metadata !== 'object') throw new TypeError('Paper metadata must be an object');
    const value = metadata as Record<string, unknown>;
    if (typeof value.id !== 'string' || value.id.length === 0) throw new TypeError('Paper id must be a non-empty string');
    if (typeof value.name !== 'string') throw new TypeError('Paper name must be a string');
    if (!Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt)) {
        throw new TypeError('Paper timestamps must be finite numbers');
    }
    if (value.sortAt !== undefined && !Number.isFinite(value.sortAt)) {
        throw new TypeError('Paper sort timestamp must be a finite number');
    }
}

function validateWorkspaceMetadata(metadata: unknown): asserts metadata is WorkspaceMetadata {
    if (!metadata || typeof metadata !== 'object') throw new TypeError('Workspace metadata must be an object');
    const { currentPaperId } = metadata as Record<string, unknown>;
    if (currentPaperId !== null && (typeof currentPaperId !== 'string' || currentPaperId.length === 0)) {
        throw new TypeError('currentPaperId must be null or a non-empty string');
    }
}

function copyShaderTemplates(templates: readonly ShaderTemplate[]): ShaderTemplate[] {
    return templates.map((template) => ({ ...template }));
}

function validatePersistedShaderTemplates(value: unknown): ShaderTemplate[] {
    const templates = parseShaderTemplateCollection(value);
    for (const template of templates) {
        if (isReservedSystemShaderTemplateUuid(template.uuid)) {
            throw new TypeError(`System shader template cannot be persisted: ${template.uuid}`);
        }
    }
    return copyShaderTemplates(templates);
}

function createWorkspaceAccess(transaction: TransactionAccess): WorkspaceStorageAccess {
    return {
        async listPaperMetadata() {
            const papers = await transaction.getAll(PAPER_METADATA_STORE);
            return papers.map((paper) => {
                validatePaperMetadata(paper);
                return paper;
            });
        },
        async getPaperMetadata(id) {
            const metadata = (await transaction.get(PAPER_METADATA_STORE, id)) ?? null;
            if (metadata !== null) validatePaperMetadata(metadata);
            return metadata;
        },
        countPaperMetadata: () => transaction.count(PAPER_METADATA_STORE),
        async getPaperData(id) {
            const data = await transaction.get(PAPER_DATA_STORE, id);
            if (data === undefined) return null;
            if (!(data instanceof ArrayBuffer)) throw new TypeError('Stored PAPER data must be an ArrayBuffer');
            return data;
        },
        async getWorkspaceMetadata() {
            const metadata = (await transaction.get(WORKSPACE_STORE, WORKSPACE_METADATA_KEY)) ?? null;
            if (metadata !== null) validateWorkspaceMetadata(metadata);
            return metadata;
        },
        async getShaderTemplates() {
            const templates = await transaction.get<unknown>(SHADER_TEMPLATE_STORE, SHADER_TEMPLATES_KEY);
            return templates === undefined ? [] : validatePersistedShaderTemplates(templates);
        },
        putShaderTemplates(templates) {
            return transaction.put(
                SHADER_TEMPLATE_STORE,
                validatePersistedShaderTemplates(templates),
                SHADER_TEMPLATES_KEY,
            );
        },
        getUserShaderTemplates() {
            return this.getShaderTemplates();
        },
        putUserShaderTemplates(templates) {
            return this.putShaderTemplates(templates);
        },
        addPaperMetadata(metadata) {
            validatePaperMetadata(metadata);
            return transaction.add(PAPER_METADATA_STORE, metadata, metadata.id);
        },
        putPaperMetadata(metadata) {
            validatePaperMetadata(metadata);
            return transaction.put(PAPER_METADATA_STORE, metadata, metadata.id);
        },
        deletePaperMetadata: (id) => transaction.delete(PAPER_METADATA_STORE, id),
        addPaperData: (id, bytes) => transaction.add(PAPER_DATA_STORE, copyBytesToArrayBuffer(bytes), id),
        putPaperData: (id, bytes) => transaction.put(PAPER_DATA_STORE, copyBytesToArrayBuffer(bytes), id),
        deletePaperData: (id) => transaction.delete(PAPER_DATA_STORE, id),
        putWorkspaceMetadata(metadata) {
            validateWorkspaceMetadata(metadata);
            return transaction.put(WORKSPACE_STORE, metadata, WORKSPACE_METADATA_KEY);
        },
    };
}

export function readWorkspace<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T): Promise<T> {
    return database.read(STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}

export function writeWorkspace<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T): Promise<T> {
    return database.write(STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}

export function loadShaderTemplates(): Promise<ShaderTemplate[]> {
    return readWorkspace((storage) => storage.getShaderTemplates());
}

export async function saveShaderTemplates(templates: readonly ShaderTemplate[]): Promise<void> {
    // Validate and detach before opening the asynchronous transaction. The
    // caller cannot change what this operation will eventually persist.
    const safeTemplates = validatePersistedShaderTemplates(templates);
    await writeWorkspace(async (storage) => {
        await storage.putShaderTemplates(safeTemplates);
    });
}

/** Return every persisted Workspace record without applying Paper-level interpretation. */
export function dumpWorkspace(): Promise<DatabaseDump> {
    return database.dumpDatabase();
}
