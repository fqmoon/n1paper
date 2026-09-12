// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { isReservedSystemShaderTemplateUuid, parseShaderTemplate, type ShaderTemplate } from '../templates/shader-template';
import { createIndexedDatabase, type DatabaseDump, type TransactionAccess } from './indexed-db';

const DATABASE_NAME = 'n1paper';
const DATABASE_VERSION = 3;
const PAPER_METADATA_STORE = 'paper-metadata';
const PAPER_DATA_STORE = 'paper-data';
const WORKSPACE_STORE = 'workspace';
const SHADER_TEMPLATE_STORE = 'shader-templates';
const WORKSPACE_METADATA_KEY = 'metadata';
const WORKSPACE_STORE_NAMES = [PAPER_METADATA_STORE, PAPER_DATA_STORE, WORKSPACE_STORE];
const STORE_NAMES = [...WORKSPACE_STORE_NAMES, SHADER_TEMPLATE_STORE];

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

export interface ShaderTemplateRecord extends ShaderTemplate {
    readonly createdAt: number;
}

/**
 * Persistence contract for user templates. UUID is the record key; mutation
 * methods return only completion, rather than IndexedDB's key or transaction.
 */
export interface ShaderTemplateStorage {
    listShaderTemplates(): Promise<ShaderTemplateRecord[]>;
    insertShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    replaceShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    deleteShaderTemplate(uuid: string): Promise<void>;
}

export interface WorkspaceStorageAccess {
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

function validateShaderTemplateUuid(uuid: unknown): asserts uuid is string {
    if (typeof uuid !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) {
        throw new TypeError('Shader template uuid must be a canonical UUID');
    }
}

function validatePersistedShaderTemplateRecord(value: unknown): ShaderTemplateRecord {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Shader template record must be an object');
    }
    const record = value as Record<string, unknown>;
    const template = parseShaderTemplate(record);
    if (isReservedSystemShaderTemplateUuid(template.uuid)) {
        throw new TypeError(`System shader template cannot be persisted: ${template.uuid}`);
    }
    if (typeof record.createdAt !== 'number' || !Number.isFinite(record.createdAt)) {
        throw new TypeError('Shader template createdAt must be a finite number');
    }
    return { ...template, createdAt: record.createdAt };
}

function validateShaderTemplateRecords(value: unknown): ShaderTemplateRecord[] {
    if (!Array.isArray(value)) throw new TypeError('Stored shader template records must be an array');
    return value.map(validatePersistedShaderTemplateRecord);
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
    return database.read(WORKSPACE_STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}

export function writeWorkspace<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T): Promise<T> {
    return database.write(WORKSPACE_STORE_NAMES, (transaction) => operation(createWorkspaceAccess(transaction)));
}

export async function listShaderTemplates(): Promise<ShaderTemplateRecord[]> {
    return database.read([SHADER_TEMPLATE_STORE], async (transaction) => {
        const records = await transaction.getAll<unknown>(SHADER_TEMPLATE_STORE);
        return validateShaderTemplateRecords(records);
    });
}

export async function insertShaderTemplate(record: ShaderTemplateRecord): Promise<void> {
    const safeRecord = validatePersistedShaderTemplateRecord(record);
    await database.write([SHADER_TEMPLATE_STORE], async (transaction) => {
        await transaction.add(SHADER_TEMPLATE_STORE, safeRecord, safeRecord.uuid);
    });
}

export async function replaceShaderTemplate(record: ShaderTemplateRecord): Promise<void> {
    const safeRecord = validatePersistedShaderTemplateRecord(record);
    await database.write([SHADER_TEMPLATE_STORE], async (transaction) => {
        const existing = await transaction.get<unknown>(SHADER_TEMPLATE_STORE, safeRecord.uuid);
        if (existing === undefined) {
            throw new Error(`Shader template does not exist: ${safeRecord.uuid}`);
        }
        await transaction.put(SHADER_TEMPLATE_STORE, safeRecord, safeRecord.uuid);
    });
}

export async function deleteShaderTemplate(uuid: string): Promise<void> {
    validateShaderTemplateUuid(uuid);
    if (isReservedSystemShaderTemplateUuid(uuid)) {
        throw new TypeError(`System shader template cannot be persisted: ${uuid}`);
    }
    await database.write([SHADER_TEMPLATE_STORE], async (transaction) => {
        await transaction.delete(SHADER_TEMPLATE_STORE, uuid);
    });
}

/** Return every persisted Workspace record without applying Paper-level interpretation. */
export function dumpWorkspace(): Promise<DatabaseDump> {
    return database.dumpDatabase();
}
