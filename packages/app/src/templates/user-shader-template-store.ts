// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import * as browserStorage from '../storage/browser-storage';
import {
    copyShaderTemplate,
    copyShaderTemplateRecord,
    createShaderTemplate,
    normalizeShaderTemplateDraft,
    parseShaderTemplate,
    parseShaderTemplateRecord,
    type ShaderTemplate,
    type ShaderTemplateDraft,
    type ShaderTemplateRecord,
    type ShaderTemplateUpdate,
} from './shader-template';

/** Persistence contract for user shader-template records only. */
export interface UserShaderTemplatePersistence {
    listShaderTemplates(): Promise<readonly ShaderTemplateRecord[]>;
    insertShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    replaceShaderTemplate(record: ShaderTemplateRecord): Promise<void>;
    deleteShaderTemplate(uuid: string): Promise<void>;
}

export interface UserShaderTemplateStoreOptions {
    persistence?: UserShaderTemplatePersistence;
    createUuid?: () => string;
    now?: () => Date | number;
}

export type UserShaderTemplateLoadValidator = (records: readonly ShaderTemplateRecord[]) => void;

function toEpochMilliseconds(value: Date | number): number {
    const timestamp = value instanceof Date ? value.getTime() : value;
    if (!Number.isFinite(timestamp)) throw new TypeError('Shader template creation time must be finite');
    return timestamp;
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

/**
 * Owns only persisted user templates. The store does not accept a system
 * catalogue, merge template kinds, or impose an ordering on user records.
 */
export class UserShaderTemplateStore {
    readonly #persistence: UserShaderTemplatePersistence;
    readonly #createUuid: () => string;
    readonly #now: () => Date | number;
    #userRecords: ShaderTemplateRecord[] = [];

    constructor(options: UserShaderTemplateStoreOptions = {}) {
        this.#persistence = options.persistence ?? browserStorage;
        this.#createUuid = options.createUuid ?? (() => crypto.randomUUID());
        this.#now = options.now ?? (() => new Date());
    }

    async initialize(validateLoadedRecords?: UserShaderTemplateLoadValidator): Promise<readonly ShaderTemplate[]> {
        // Legacy records remain readable so the App can retain and expose their
        // original metadata without converting the source or version.
        const loaded = parseShaderTemplateRecords(await this.#persistence.listShaderTemplates());
        validateLoadedRecords?.(loaded.map(copyShaderTemplateRecord));
        // Keep the old directory if listing or validation fails. The source
        // order is retained; this store deliberately does not sort records.
        this.#userRecords = loaded.map(copyShaderTemplateRecord);
        return this.listTemplates();
    }

    listTemplates(): ShaderTemplate[] {
        return this.#userRecords.map(copyShaderTemplate);
    }

    listUserTemplates(): ShaderTemplate[] {
        return this.listTemplates();
    }

    /** Return user records, including the directory timestamp used for ordering. */
    listTemplateRecords(): ShaderTemplateRecord[] {
        return this.#userRecords.map(copyShaderTemplateRecord);
    }

    getTemplate(uuid: string): ShaderTemplate | null {
        const template = this.#userRecords.find((candidate) => candidate.uuid === uuid);
        return template === undefined ? null : copyShaderTemplate(template);
    }

    async createTemplate(draft: ShaderTemplateDraft): Promise<ShaderTemplate> {
        return this.createTemplateWithUuid(this.#createUuid(), draft);
    }

    /**
     * Create a user record with an identity checked by the owning manager.
     * This store intentionally does not interpret any UUID as system-owned.
     */
    async createTemplateWithUuid(uuid: string, draft: ShaderTemplateDraft): Promise<ShaderTemplate> {
        const template = createShaderTemplate(normalizeShaderTemplateDraft(draft), () => uuid);
        if (this.#userRecords.some((record) => record.uuid === template.uuid)) {
            throw new Error(`Shader template uuid already exists: ${template.uuid}`);
        }
        const record: ShaderTemplateRecord = {
            ...template,
            createdAt: toEpochMilliseconds(this.#now()),
        };
        await this.#persistence.insertShaderTemplate(copyShaderTemplateRecord(record));
        this.#appendUserRecord(record);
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
        this.#replaceUserRecord(record);
        return copyShaderTemplate(candidate);
    }

    #appendUserRecord(record: ShaderTemplateRecord): void {
        this.#userRecords = [...this.#userRecords, copyShaderTemplateRecord(record)];
    }

    #replaceUserRecord(record: ShaderTemplateRecord): void {
        this.#userRecords = this.#userRecords.map((candidate) => (
            candidate.uuid === record.uuid ? copyShaderTemplateRecord(record) : candidate
        ));
    }

    #removeUserRecord(uuid: string): void {
        this.#userRecords = this.#userRecords.filter((record) => record.uuid !== uuid);
    }

    #assertUserTemplate(uuid: string): void {
        this.#requireUserRecord(uuid);
    }

    #requireUserRecord(uuid: string): ShaderTemplateRecord {
        const record = this.#userRecords.find((candidate) => candidate.uuid === uuid);
        if (record === undefined) throw new Error(`Shader template not found: ${uuid}`);
        return record;
    }
}

export function createUserShaderTemplateStore(options: UserShaderTemplateStoreOptions = {}): UserShaderTemplateStore {
    return new UserShaderTemplateStore(options);
}
