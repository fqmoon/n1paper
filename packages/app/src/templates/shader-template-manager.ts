// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import {
    copyShaderTemplate,
    parseShaderTemplateCollection,
    ShaderTemplateReadOnlyError,
    type ShaderTemplate,
    type ShaderTemplateDraft,
    type ShaderTemplateRecord,
    type ShaderTemplateUpdate,
} from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES, SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';
import {
    UserShaderTemplateStore,
    type UserShaderTemplateStoreOptions,
} from './user-shader-template-store';

export type ShaderTemplateSource = 'system' | 'experimental' | 'user';

/** A complete item in the merged template directory. */
export interface ShaderTemplateDirectoryItem extends ShaderTemplate {
    readonly source: ShaderTemplateSource;
}

export interface ShaderTemplateManagerOptions {
    systemTemplates?: readonly ShaderTemplate[];
    experimentalTemplates?: readonly ShaderTemplate[];
    userStore?: UserShaderTemplateStore;
    userStoreOptions?: UserShaderTemplateStoreOptions;
    createUuid?: () => string;
}

function compareUserRecords(left: ShaderTemplateRecord, right: ShaderTemplateRecord): number {
    if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
    if (left.uuid === right.uuid) return 0;
    return left.uuid < right.uuid ? -1 : 1;
}

function toDirectoryItem(template: ShaderTemplate, source: ShaderTemplateSource): ShaderTemplateDirectoryItem {
    return {
        ...copyShaderTemplate(template),
        source,
    };
}

/**
 * Owns the runtime directory formed by immutable App-shipped templates and the
 * persisted user-template store. UUID ownership belongs here: the user store
 * only persists records after this manager has selected an available UUID.
 * Every shipped template, stable or experimental, is read-only.
 */
export class ShaderTemplateManager {
    readonly #systemTemplates: readonly ShaderTemplate[];
    readonly #experimentalTemplates: readonly ShaderTemplate[];
    readonly #readOnlyUuids: ReadonlySet<string>;
    readonly #userStore: UserShaderTemplateStore;
    readonly #createUuid: () => string;
    #userDirectoryAvailable = false;

    constructor(options: ShaderTemplateManagerOptions = {}) {
        const systemTemplates = parseShaderTemplateCollection(options.systemTemplates ?? SYSTEM_SHADER_TEMPLATES);
        const experimentalTemplates = parseShaderTemplateCollection(options.experimentalTemplates ?? EXPERIMENTAL_SHADER_TEMPLATES);
        const readOnlyUuids = new Set<string>();
        for (const [origin, templates] of [['system', systemTemplates], ['experimental', experimentalTemplates]] as const) {
            for (const template of templates) {
                if (readOnlyUuids.has(template.uuid)) {
                    throw new Error(`Duplicate ${origin} shader template uuid: ${template.uuid}`);
                }
                readOnlyUuids.add(template.uuid);
            }
        }

        this.#systemTemplates = systemTemplates.map(copyShaderTemplate);
        this.#experimentalTemplates = experimentalTemplates.map(copyShaderTemplate);
        this.#readOnlyUuids = readOnlyUuids;
        this.#userStore = options.userStore
            ?? new UserShaderTemplateStore(options.userStoreOptions);
        this.#createUuid = options.createUuid ?? (() => crypto.randomUUID());
    }

    async initialize(): Promise<readonly ShaderTemplateDirectoryItem[]> {
        try {
            await this.#userStore.initialize((records) => this.#assertNoReadOnlyUuidConflicts(records));
            this.#userDirectoryAvailable = true;
        } catch (error) {
            // Before the first successful load only the immutable App-shipped
            // catalogues are available. A later failed refresh preserves the
            // prior valid user directory held by the user store.
            throw error;
        }
        return this.listTemplates();
    }

    listTemplates(): ShaderTemplateDirectoryItem[] {
        const systems = this.#systemTemplates.map((template) => toDirectoryItem(template, 'system'));
        const experimentals = this.#experimentalTemplates.map((template) => toDirectoryItem(template, 'experimental'));
        if (!this.#userDirectoryAvailable) return [...systems, ...experimentals];

        const users = this.#userStore
            .listTemplateRecords()
            .sort(compareUserRecords)
            .map((record) => toDirectoryItem(record, 'user'));
        return [...systems, ...experimentals, ...users];
    }

    listUserTemplates(): ShaderTemplateDirectoryItem[] {
        return this.listTemplates().filter((template) => template.source === 'user');
    }

    getTemplate(uuid: string): ShaderTemplateDirectoryItem | null {
        return this.listTemplates().find((template) => template.uuid === uuid) ?? null;
    }

    async createTemplate(draft: ShaderTemplateDraft): Promise<ShaderTemplateDirectoryItem> {
        this.#assertUserDirectoryAvailable();
        const uuid = this.#createUuid();
        this.#assertAvailableUuid(uuid);
        const created = await this.#userStore.createTemplateWithUuid(uuid, draft);
        return toDirectoryItem(created, 'user');
    }

    async renameTemplate(uuid: string, name: string): Promise<ShaderTemplateDirectoryItem> {
        this.#assertMutableUuid(uuid);
        const renamed = await this.#userStore.renameTemplate(uuid, name);
        return toDirectoryItem(renamed, 'user');
    }

    async updateTemplate(uuid: string, update: ShaderTemplateUpdate): Promise<ShaderTemplateDirectoryItem> {
        this.#assertMutableUuid(uuid);
        const updated = await this.#userStore.updateTemplate(uuid, update);
        return toDirectoryItem(updated, 'user');
    }

    async overwriteTemplate(template: ShaderTemplate): Promise<ShaderTemplateDirectoryItem> {
        this.#assertMutableUuid(template.uuid);
        const overwritten = await this.#userStore.overwriteTemplate(template);
        return toDirectoryItem(overwritten, 'user');
    }

    async deleteTemplate(uuid: string): Promise<void> {
        this.#assertMutableUuid(uuid);
        await this.#userStore.deleteTemplate(uuid);
    }

    list(): ShaderTemplateDirectoryItem[] { return this.listTemplates(); }
    get(uuid: string): ShaderTemplateDirectoryItem | null { return this.getTemplate(uuid); }
    create(draft: ShaderTemplateDraft): Promise<ShaderTemplateDirectoryItem> { return this.createTemplate(draft); }
    rename(uuid: string, name: string): Promise<ShaderTemplateDirectoryItem> { return this.renameTemplate(uuid, name); }
    update(uuid: string, update: ShaderTemplateUpdate): Promise<ShaderTemplateDirectoryItem> {
        return this.updateTemplate(uuid, update);
    }
    remove(uuid: string): Promise<void> { return this.deleteTemplate(uuid); }

    #assertAvailableUuid(uuid: string): void {
        if (this.#readOnlyUuids.has(uuid)
            || this.#userStore.listTemplateRecords().some((record) => record.uuid === uuid)) {
            throw new Error(`Shader template uuid already exists: ${uuid}`);
        }
    }

    #assertNoReadOnlyUuidConflicts(records: readonly ShaderTemplateRecord[]): void {
        for (const record of records) {
            if (this.#readOnlyUuids.has(record.uuid)) {
                throw new Error(`Persisted shader template conflicts with a read-only uuid: ${record.uuid}`);
            }
        }
    }

    #assertMutableUuid(uuid: string): void {
        if (this.#readOnlyUuids.has(uuid)) throw new ShaderTemplateReadOnlyError(uuid);
        this.#assertUserDirectoryAvailable();
    }

    #assertUserDirectoryAvailable(): void {
        if (!this.#userDirectoryAvailable) {
            throw new Error('User shader template directory is unavailable');
        }
    }
}

export function createShaderTemplateManager(options: ShaderTemplateManagerOptions = {}): ShaderTemplateManager {
    return new ShaderTemplateManager(options);
}
