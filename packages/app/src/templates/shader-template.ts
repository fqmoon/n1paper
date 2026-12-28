// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** A shader template. UUID is identity; name is only presentation metadata. */
export interface ShaderTemplate {
    readonly uuid: string;
    readonly name: string;
    readonly shaderSource: string;
    readonly shaderApiVersion: number;
}

/**
 * A user-template directory record. The creation timestamp belongs to the
 * directory/persistence boundary, not to the UI template model.
 */
export interface ShaderTemplateRecord extends ShaderTemplate {
    readonly createdAt: number;
}

export type ShaderTemplateDraft = Omit<ShaderTemplate, 'uuid'>;
export type ShaderTemplateUpdate = Partial<ShaderTemplateDraft>;

/** Stable identity for the default App-shipped system template. */
export const SYSTEM_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000001';
export const DEFAULT_SHADER_TEMPLATE_UUID = SYSTEM_SHADER_TEMPLATE_UUID;
/** Stable identity for the built-in grid paper system template. */
export const GRID_PAPER_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000002';
/** Stable identity for the built-in HUD system template. */
export const HUD_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000004';
/** Stable identity for the built-in rainbow brush system template. */
export const RAINBOW_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000005';
/** Stable identity for the built-in ghost brush system template. */
export const GHOST_PEN_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000007';
/** Stable identity for the built-in outline brush system template. */
export const OUTLINE_PEN_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000008';
/** Stable identity for the built-in falling-leaves effect system template. */
export const FALLING_LEAVES_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000009';
/** Stable identity for the experimental Cornell box path-tracing template. */
export const PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-000000000006';
/** Stable identity for the experimental breakout game template. */
export const BREAKOUT_SHADER_TEMPLATE_UUID = '00000000-0000-4000-8000-00000000000a';
export class ShaderTemplateReadOnlyError extends Error {
    constructor(uuid: string) {
        super(`Shader template is read-only: ${uuid}`);
        this.name = 'ShaderTemplateReadOnlyError';
    }
}

export class ShaderTemplateValidationError extends TypeError {
    constructor(message: string) {
        super(`Invalid shader template: ${message}`);
        this.name = 'ShaderTemplateValidationError';
    }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function copyTemplate(template: ShaderTemplate): ShaderTemplate {
    return {
        uuid: template.uuid,
        name: template.name,
        shaderSource: template.shaderSource,
        shaderApiVersion: template.shaderApiVersion,
    };
}

/** Validate and copy one template at an App persistence boundary. */
export function parseShaderTemplate(value: unknown): ShaderTemplate {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new ShaderTemplateValidationError('template must be an object');
    }
    const record = value as Record<string, unknown>;
    if (typeof record.uuid !== 'string' || !UUID_PATTERN.test(record.uuid)) {
        throw new ShaderTemplateValidationError('uuid must be a canonical UUID');
    }
    if (typeof record.name !== 'string' || record.name.trim() === '') {
        throw new ShaderTemplateValidationError('name must be a non-empty string');
    }
    if (typeof record.shaderSource !== 'string' || record.shaderSource.trim() === '') {
        throw new ShaderTemplateValidationError('shaderSource must be a non-blank string');
    }
    if (!Number.isSafeInteger(record.shaderApiVersion) || (record.shaderApiVersion as number) <= 0) {
        throw new ShaderTemplateValidationError('shaderApiVersion must be a positive safe integer');
    }
    return {
        uuid: record.uuid,
        name: record.name.trim(),
        shaderSource: record.shaderSource,
        shaderApiVersion: record.shaderApiVersion as number,
    };
}

export function copyShaderTemplate(template: ShaderTemplate): ShaderTemplate {
    return copyTemplate(parseShaderTemplate(template));
}

export function parseShaderTemplateRecord(value: unknown): ShaderTemplateRecord {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new ShaderTemplateValidationError('template record must be an object');
    }
    const record = value as Record<string, unknown>;
    const template = parseShaderTemplate(record);
    if (typeof record.createdAt !== 'number' || !Number.isFinite(record.createdAt)) {
        throw new ShaderTemplateValidationError('createdAt must be a finite number');
    }
    return {
        ...template,
        createdAt: record.createdAt,
    };
}

export function copyShaderTemplateRecord(record: ShaderTemplateRecord): ShaderTemplateRecord {
    return parseShaderTemplateRecord(record);
}

export function parseShaderTemplateCollection(value: unknown): ShaderTemplate[] {
    if (!Array.isArray(value)) throw new ShaderTemplateValidationError('templates must be an array');
    const templates = value.map(parseShaderTemplate);
    const uuids = new Set<string>();
    for (const template of templates) {
        if (uuids.has(template.uuid)) {
            throw new ShaderTemplateValidationError(`duplicate uuid: ${template.uuid}`);
        }
        uuids.add(template.uuid);
    }
    return templates;
}

export function normalizeShaderTemplateDraft(value: unknown): ShaderTemplateDraft {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new ShaderTemplateValidationError('template draft must be an object');
    }
    const record = value as Record<string, unknown>;
    const parsed = parseShaderTemplate({
        // Validation-only placeholder; it must not alias a system template UUID.
        uuid: '00000000-0000-4000-8000-000000000003',
        name: record.name,
        shaderSource: record.shaderSource,
        shaderApiVersion: record.shaderApiVersion,
    });
    return {
        name: parsed.name,
        shaderSource: parsed.shaderSource,
        shaderApiVersion: parsed.shaderApiVersion,
    };
}

export function isSameShaderTemplate(left: ShaderTemplate, right: ShaderTemplate): boolean {
    return left.uuid === right.uuid
        && left.name === right.name
        && left.shaderSource === right.shaderSource
        && left.shaderApiVersion === right.shaderApiVersion;
}

/** Generate a fresh identity without sharing mutable template state. */
export function createShaderTemplate(draft: ShaderTemplateDraft, createUuid: () => string = () => crypto.randomUUID()): ShaderTemplate {
    const normalized = normalizeShaderTemplateDraft(draft);
    const uuid = createUuid();
    if (typeof uuid !== 'string' || !UUID_PATTERN.test(uuid)) {
        throw new ShaderTemplateValidationError('generated uuid must be a canonical UUID');
    }
    return copyTemplate({
        uuid,
        name: normalized.name,
        shaderSource: normalized.shaderSource,
        shaderApiVersion: normalized.shaderApiVersion,
    });
}
