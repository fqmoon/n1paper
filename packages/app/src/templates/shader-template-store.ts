// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import * as browserStorage from '../storage/browser-storage';
import {
    copyShaderTemplate,
    createShaderTemplate,
    normalizeShaderTemplateDraft,
    parseShaderTemplate,
    mergeShaderTemplates,
    parseShaderTemplateCollection,
    ShaderTemplateReadOnlyError,
    type ShaderTemplate,
    type ShaderTemplateDraft,
    type ShaderTemplateUpdate,
} from './shader-template';

export interface ShaderTemplatePersistence {
    loadShaderTemplates(): Promise<ShaderTemplate[]>;
    saveShaderTemplates(templates: readonly ShaderTemplate[]): Promise<void>;
}

export interface ShaderTemplateStoreOptions {
    systemTemplates?: readonly ShaderTemplate[];
    persistence?: ShaderTemplatePersistence;
    createUuid?: () => string;
}

/**
 * Owns the merged system/user catalogue. System entries are supplied by the
 * App and are never sent to persistence. Every mutation is persist-then-swap,
 * so a failed write leaves the previous in-memory collection untouched.
 */
export class ShaderTemplateStore {
    readonly #persistence: ShaderTemplatePersistence;
    readonly #createUuid: () => string;
    readonly #systemTemplates: readonly ShaderTemplate[];
    readonly #systemUuids: ReadonlySet<string>;
    #userTemplates: ShaderTemplate[] = [];

    constructor(options: ShaderTemplateStoreOptions = {}) {
        this.#persistence = options.persistence ?? browserStorage;
        this.#createUuid = options.createUuid ?? (() => crypto.randomUUID());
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
        const loaded = parseShaderTemplateCollection(await this.#persistence.loadShaderTemplates());
        for (const template of loaded) {
            if (this.#systemUuids.has(template.uuid)) {
                throw new Error(`Persisted shader template conflicts with system uuid: ${template.uuid}`);
            }
        }
        // Keep the old collection if loading or validation fails.
        this.#userTemplates = loaded.map(copyShaderTemplate);
        return this.listTemplates();
    }

    listTemplates(): ShaderTemplate[] {
        return mergeShaderTemplates(this.#systemTemplates, this.#userTemplates);
    }

    listUserTemplates(): ShaderTemplate[] {
        return this.#userTemplates.map(copyShaderTemplate);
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
        if (this.#systemUuids.has(template.uuid) || this.#userTemplates.some((candidate) => candidate.uuid === template.uuid)) {
            throw new Error(`Shader template uuid already exists: ${template.uuid}`);
        }
        const next = [...this.#userTemplates, template];
        await this.#saveAndSwap(next);
        return copyShaderTemplate(template);
    }

    async renameTemplate(uuid: string, name: string): Promise<ShaderTemplate> {
        this.#assertUserTemplate(uuid);
        const candidate = parseShaderTemplate({
            ...this.#requireUserTemplate(uuid),
            name,
        });
        return this.#updateUserTemplate(uuid, candidate);
    }

    async updateTemplate(uuid: string, update: ShaderTemplateUpdate): Promise<ShaderTemplate> {
        this.#assertUserTemplate(uuid);
        if (update === null || typeof update !== 'object') {
            throw new TypeError('Shader template update must be an object');
        }
        const current = this.#requireUserTemplate(uuid);
        const proposedUuid = (update as unknown as Record<string, unknown>).uuid;
        if (proposedUuid !== undefined && proposedUuid !== uuid) {
            throw new Error('Shader template uuid is immutable');
        }
        const candidate = parseShaderTemplate({ ...current, ...update, uuid });
        return this.#updateUserTemplate(uuid, candidate);
    }

    /** Replace a user template by UUID; its identity cannot be changed. */
    async overwriteTemplate(template: ShaderTemplate): Promise<ShaderTemplate> {
        this.#assertUserTemplate(template.uuid);
        const candidate = parseShaderTemplate(template);
        return this.#updateUserTemplate(template.uuid, candidate);
    }

    async deleteTemplate(uuid: string): Promise<void> {
        this.#assertUserTemplate(uuid);
        const next = this.#userTemplates.filter((template) => template.uuid !== uuid);
        await this.#saveAndSwap(next);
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
        const index = this.#userTemplates.findIndex((template) => template.uuid === uuid);
        if (index < 0) throw new Error(`Shader template not found: ${uuid}`);
        const next = [...this.#userTemplates];
        next[index] = copyShaderTemplate(candidate);
        await this.#saveAndSwap(next);
        return copyShaderTemplate(candidate);
    }

    async #saveAndSwap(next: readonly ShaderTemplate[]): Promise<void> {
        const validated = parseShaderTemplateCollection(next);
        for (const template of validated) {
            if (this.#systemUuids.has(template.uuid)) {
                throw new ShaderTemplateReadOnlyError(template.uuid);
            }
        }
        await this.#persistence.saveShaderTemplates(validated.map(copyShaderTemplate));
        this.#userTemplates = validated.map(copyShaderTemplate);
    }

    #assertUserTemplate(uuid: string): void {
        if (this.#systemUuids.has(uuid)) throw new ShaderTemplateReadOnlyError(uuid);
        this.#requireUserTemplate(uuid);
    }

    #requireUserTemplate(uuid: string): ShaderTemplate {
        const template = this.#userTemplates.find((candidate) => candidate.uuid === uuid);
        if (template === undefined) throw new Error(`Shader template not found: ${uuid}`);
        return template;
    }
}

export { ShaderTemplateStore as ShaderTemplateManager, ShaderTemplateStore as ShaderTemplateLibrary };

export function createShaderTemplateStore(options: ShaderTemplateStoreOptions = {}): ShaderTemplateStore {
    return new ShaderTemplateStore(options);
}
