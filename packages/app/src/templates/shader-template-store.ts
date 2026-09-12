// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import * as browserStorage from '../storage/browser-storage';
import {
    copyShaderTemplate,
    copyShaderTemplateRecord,
    createShaderTemplate,
    normalizeShaderTemplateDraft,
    parseShaderTemplate,
    parseShaderTemplateCollection,
    parseShaderTemplateRecord,
    mergeShaderTemplates,
    ShaderTemplateReadOnlyError,
    type ShaderTemplate,
    type ShaderTemplateDraft,
    type ShaderTemplateRecord,
    type ShaderTemplateUpdate,
} from './shader-template';

/**
 * Repository contract for the user-template directory.
 *
 * Listing is needed to initialize the in-memory catalogue. Mutations are
 * single-record operations with distinct create and update semantics. The
 * repository owns no ordering or UI-template interpretation.
 */
export interface ShaderTemplatePersistence {
    listShaderTemplates(): Promise<readonly ShaderTemplateRecord[]>;
    insertShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    replaceShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    deleteShaderTemplate(uuid: string): Promise<void>;
}

export interface ShaderTemplateStoreOptions {
    systemTemplates?: readonly ShaderTemplate[];
    persistence?: ShaderTemplatePersistence;
    createUuid?: () => string;
    now?: () => Date | number;
}

function toEpochMilliseconds(value: Date | number): number {
    const timestamp = value instanceof Date ? value.getTime() : value;
    if (!Number.isFinite(timestamp)) throw new TypeError('Shader template creation time must be finite');
    return timestamp;
}

function compareTemplateRecords(left: ShaderTemplateRecord, right: ShaderTemplateRecord): number {
    if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
    if (left.uuid === right.uuid) return 0;
    return left.uuid < right.uuid ? -1 : 1;
}

function parseShaderTemplateRecords(value: unknown): ShaderTemplateRecord[] {
    if (!Array.isArray(value)) throw new TypeError('Shader template records must be an array');
    const records = value.map(parseShaderTemplateRecord);
    const uuids = new Set<string>();
    for (const record of records) {
        if (uuids.has(record.uuid)) {
            throw new Error(`duplicate uuid: ${record.uuid}`);
        }
        uuids.add(record.uuid);
    }
    return records;
}

function sortTemplateRecords(records: readonly ShaderTemplateRecord[]): ShaderTemplateRecord[] {
    return records.map(copyShaderTemplateRecord).sort(compareTemplateRecords);
}

/**
 * Owns the merged system/user catalogue. System entries are supplied by the
 * App and are never sent to persistence. User records are kept with their
 * directory timestamp, while all public template methods expose only the
 * ShaderTemplate content model.
 */
export class ShaderTemplateStore {
    readonly #persistence: ShaderTemplatePersistence;
    readonly #createUuid: () => string;
    readonly #now: () => Date | number;
    readonly #systemTemplates: readonly ShaderTemplate[];
    readonly #systemUuids: ReadonlySet<string>;
    #userRecords: ShaderTemplateRecord[] = [];

    constructor(options: ShaderTemplateStoreOptions = {}) {
        // browser-storage supplies the same repository contract in the
        // integrated App; callers may inject an equivalent repository.
        this.#persistence = options.persistence ?? browserStorage;
        this.#createUuid = options.createUuid ?? (() => crypto.randomUUID());
        this.#now = options.now ?? (() => new Date());

        const systemTemplates = parseShaderTemplateCollection(options.systemTemplates ?? []);
        const systemUuids = new Set<string>();
        for (const template of systemTemplates) {
            if (systemUuids.has(template.uuid)) {
                throw new Error(`Duplicate system shader template uuid: ${template.uuid}`);
            }
            systemUuids.add(template.uuid);
        }
        this.#systemTemplates = systemTemplates.map(copyShaderTemplate);
        this.#systemUuids = systemUuids;
    }

    async initialize(): Promise<readonly ShaderTemplate[]> {
        const loaded = parseShaderTemplateRecords(await this.#persistence.listShaderTemplates());
        for (const record of loaded) {
            if (this.#systemUuids.has(record.uuid)) {
                throw new Error(`Persisted shader template conflicts with system uuid: ${record.uuid}`);
            }
        }
        // Keep the old directory if listing or validation fails.
        this.#userRecords = sortTemplateRecords(loaded);
        return this.listTemplates();
    }

    listTemplates(): ShaderTemplate[] {
        return mergeShaderTemplates(
            this.#systemTemplates,
            this.#userRecords.map(copyShaderTemplate),
        );
    }

    listUserTemplates(): ShaderTemplate[] {
        return this.#userRecords.map(copyShaderTemplate);
    }

    getTemplate(uuid: string): ShaderTemplate | null {
        const template = this.listTemplates().find((candidate) => candidate.uuid === uuid);
        return template ?? null;
    }

    isSystemTemplate(uuid: string): boolean {
        return this.#systemUuids.has(uuid);
    }

    async createTemplate(draft: ShaderTemplateDraft): Promise<ShaderTemplate> {
        const template = createShaderTemplate(normalizeShaderTemplateDraft(draft), this.#createUuid);
        if (this.#systemUuids.has(template.uuid) || this.#userRecords.some((record) => record.uuid === template.uuid)) {
            throw new Error(`Shader template uuid already exists: ${template.uuid}`);
        }
        const record: ShaderTemplateRecord = {
            ...template,
            createdAt: toEpochMilliseconds(this.#now()),
        };
        await this.#persistence.insertShaderTemplate(copyShaderTemplateRecord(record));
        this.#mergeUserRecord(record);
        return copyShaderTemplate(template);
    }

    async renameTemplate(uuid: string, name: string): Promise<ShaderTemplate> {
        this.#assertUserTemplate(uuid);
        const candidate = parseShaderTemplate({
            ...this.#requireUserRecord(uuid),
            name,
        });
        return this.#updateUserTemplate(uuid, candidate);
    }

    async updateTemplate(uuid: string, update: ShaderTemplateUpdate): Promise<ShaderTemplate> {
        this.#assertUserTemplate(uuid);
        if (update === null || typeof update !== 'object') {
            throw new TypeError('Shader template update must be an object');
        }
        const current = this.#requireUserRecord(uuid);
        const proposedUuid = (update as { uuid?: unknown }).uuid;
        if (proposedUuid !== undefined && proposedUuid !== uuid) {
            throw new Error('Shader template uuid is immutable');
        }
        const candidate = parseShaderTemplate({ ...current, ...update, uuid });
        return this.#updateUserTemplate(uuid, candidate);
    }

    /** Replace a user template by UUID; its identity and creation time persist. */
    async overwriteTemplate(template: ShaderTemplate): Promise<ShaderTemplate> {
        this.#assertUserTemplate(template.uuid);
        const candidate = parseShaderTemplate(template);
        return this.#updateUserTemplate(template.uuid, candidate);
    }

    async deleteTemplate(uuid: string): Promise<void> {
        this.#assertUserTemplate(uuid);
        await this.#persistence.deleteShaderTemplate(uuid);
        this.#removeUserRecord(uuid);
    }

    // Explicit aliases make the CRUD vocabulary usable by UI code without
    // exposing a second state or persistence path.
    list(): ShaderTemplate[] { return this.listTemplates(); }
    get(uuid: string): ShaderTemplate | null { return this.getTemplate(uuid); }
    create(draft: ShaderTemplateDraft): Promise<ShaderTemplate> { return this.createTemplate(draft); }
    rename(uuid: string, name: string): Promise<ShaderTemplate> { return this.renameTemplate(uuid, name); }
    update(uuid: string, update: ShaderTemplateUpdate): Promise<ShaderTemplate> { return this.updateTemplate(uuid, update); }
    remove(uuid: string): Promise<void> { return this.deleteTemplate(uuid); }

    async #updateUserTemplate(uuid: string, candidate: ShaderTemplate): Promise<ShaderTemplate> {
        const current = this.#requireUserRecord(uuid);
        const record: ShaderTemplateRecord = {
            ...candidate,
            createdAt: current.createdAt,
        };
        await this.#persistence.replaceShaderTemplate(copyShaderTemplateRecord(record));
        this.#mergeUserRecord(record);
        return copyShaderTemplate(candidate);
    }

    #mergeUserRecord(record: ShaderTemplateRecord): void {
        const next = this.#userRecords.filter((candidate) => candidate.uuid !== record.uuid);
        next.push(copyShaderTemplateRecord(record));
        this.#userRecords = sortTemplateRecords(next);
    }

    #removeUserRecord(uuid: string): void {
        this.#userRecords = this.#userRecords.filter((record) => record.uuid !== uuid);
    }

    #assertUserTemplate(uuid: string): void {
        if (this.#systemUuids.has(uuid)) throw new ShaderTemplateReadOnlyError(uuid);
        this.#requireUserRecord(uuid);
    }

    #requireUserRecord(uuid: string): ShaderTemplateRecord {
        const record = this.#userRecords.find((candidate) => candidate.uuid === uuid);
        if (record === undefined) throw new Error(`Shader template not found: ${uuid}`);
        return record;
    }
}

export { ShaderTemplateStore as ShaderTemplateManager, ShaderTemplateStore as ShaderTemplateLibrary };

export function createShaderTemplateStore(options: ShaderTemplateStoreOptions = {}): ShaderTemplateStore {
    return new ShaderTemplateStore(options);
}
