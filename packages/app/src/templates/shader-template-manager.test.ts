// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import {
    GRID_PAPER_SHADER_TEMPLATE_UUID,
    POINTER_RING_SHADER_TEMPLATE_UUID,
    RAINBOW_SHADER_TEMPLATE_UUID,
    ShaderTemplateReadOnlyError,
    type ShaderTemplate,
    type ShaderTemplateRecord,
} from './shader-template';
import { ShaderTemplateManager } from './shader-template-manager';
import { EXPERIMENTAL_SHADER_TEMPLATES, SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';
import {
    UserShaderTemplateStore,
    type UserShaderTemplatePersistence,
} from './user-shader-template-store';

const systemTemplate: ShaderTemplate = {
    uuid: '00000000-0000-4000-8000-000000000001',
    name: 'System',
    shaderSource: 'system source',
    shaderApiVersion: 3,
};

function record(uuid: string, name: string, createdAt: number, shaderApiVersion = 3): ShaderTemplateRecord {
    return {
        uuid,
        name,
        shaderSource: `${name} source`,
        shaderApiVersion,
        createdAt,
    };
}

function persistence(initial: ShaderTemplateRecord[] = []): UserShaderTemplatePersistence {
    let records = initial.map((item) => ({ ...item }));
    return {
        async listShaderTemplates() {
            return records.map((item) => ({ ...item }));
        },
        async insertShaderTemplate(item) {
            records = [...records, { ...item }];
        },
        async replaceShaderTemplate(item) {
            records = records.map((candidate) => candidate.uuid === item.uuid ? { ...item } : candidate);
        },
        async deleteShaderTemplate(uuid) {
            records = records.filter((item) => item.uuid !== uuid);
        },
    };
}

test('returns complete source-tagged entries with systems first and sorted users', async () => {
    const store = new UserShaderTemplateStore({
        persistence: persistence([
            record('00000000-0000-4000-8000-000000000011', 'Later UUID', 100),
            record('00000000-0000-4000-8000-000000000010', 'Earlier UUID', 100),
        ]),
    });
    // Omitting experimentalTemplates loads the shipped catalogue, which these
    // fixtures are not about.
    const manager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        experimentalTemplates: [],
        userStore: store,
    });

    await expect(manager.initialize()).resolves.toEqual([
        { ...systemTemplate, source: 'system' },
        {
            uuid: '00000000-0000-4000-8000-000000000010',
            name: 'Earlier UUID',
            shaderSource: 'Earlier UUID source',
            shaderApiVersion: 3,
            source: 'user',
        },
        {
            uuid: '00000000-0000-4000-8000-000000000011',
            name: 'Later UUID',
            shaderSource: 'Later UUID source',
            shaderApiVersion: 3,
            source: 'user',
        },
    ]);
});

test('lists built-in templates in catalogue order before user initialization', () => {
    const manager = new ShaderTemplateManager();

    expect(manager.listTemplates()).toEqual([
        ...SYSTEM_SHADER_TEMPLATES.map((template) => ({ ...template, source: 'system' as const })),
        ...EXPERIMENTAL_SHADER_TEMPLATES.map((template) => ({ ...template, source: 'experimental' as const })),
    ]);
    expect(manager.getTemplate(GRID_PAPER_SHADER_TEMPLATE_UUID)).toEqual({
        ...SYSTEM_SHADER_TEMPLATES[1],
        source: 'system',
    });
    expect(manager.getTemplate(POINTER_RING_SHADER_TEMPLATE_UUID)).toEqual({
        ...SYSTEM_SHADER_TEMPLATES[2],
        source: 'system',
    });
});

test('keeps systems visible when initialization fails and rejects the error', async () => {
    const store = new UserShaderTemplateStore({
        persistence: {
            ...persistence(),
            async listShaderTemplates() {
                throw new Error('storage unavailable');
            },
        },
    });
    const manager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        experimentalTemplates: [],
        userStore: store,
    });

    await expect(manager.initialize()).rejects.toThrow('storage unavailable');
    expect(manager.listTemplates()).toEqual([{ ...systemTemplate, source: 'system' }]);
    await expect(manager.createTemplate({ name: 'Blocked', shaderSource: 'source', shaderApiVersion: 2 }))
        .rejects.toThrow(/directory is unavailable/);
});

test('retains and updates legacy user templates without version conversion', async () => {
    const legacy = record('00000000-0000-4000-8000-000000000010', 'Legacy', 100, 2);
    const store = new UserShaderTemplateStore({ persistence: persistence([legacy]) });
    const manager = new ShaderTemplateManager({ systemTemplates: [systemTemplate], userStore: store });

    await manager.initialize();
    await expect(manager.updateTemplate(legacy.uuid, { shaderSource: 'rewritten' })).resolves.toEqual({
        uuid: legacy.uuid,
        name: legacy.name,
        shaderSource: 'rewritten',
        shaderApiVersion: 2,
        source: 'user',
    });
    expect(manager.getTemplate(legacy.uuid)).toEqual({
        uuid: legacy.uuid,
        name: legacy.name,
        shaderSource: 'rewritten',
        shaderApiVersion: 2,
        source: 'user',
    });
});

test('accepts a system template with a non-current version as metadata', () => {
    expect(() => new ShaderTemplateManager({
        systemTemplates: [{ ...systemTemplate, shaderApiVersion: 2 }],
    })).not.toThrow();
});

test('manager owns system protection and UUID conflict checks', async () => {
    const store = new UserShaderTemplateStore({
        persistence: persistence([record('00000000-0000-4000-8000-000000000010', 'User', 100)]),
    });
    const manager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        userStore: store,
        createUuid: () => systemTemplate.uuid,
    });
    await manager.initialize();

    await expect(manager.renameTemplate(systemTemplate.uuid, 'Changed'))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(manager.updateTemplate(systemTemplate.uuid, { name: 'Changed' }))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(manager.overwriteTemplate({ ...systemTemplate, name: 'Changed' }))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(manager.deleteTemplate(systemTemplate.uuid))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(manager.createTemplate({ name: 'Conflict', shaderSource: 'source', shaderApiVersion: 3 }))
        .rejects.toThrow(/already exists/);

    const userConflictManager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        userStore: store,
        createUuid: () => '00000000-0000-4000-8000-000000000010',
    });
    await userConflictManager.initialize();
    await expect(userConflictManager.createTemplate({ name: 'Conflict', shaderSource: 'source', shaderApiVersion: 3 }))
        .rejects.toThrow(/already exists/);
});

test.each([GRID_PAPER_SHADER_TEMPLATE_UUID, POINTER_RING_SHADER_TEMPLATE_UUID, RAINBOW_SHADER_TEMPLATE_UUID])('protects the built-in template %s as read-only', async (uuid) => {
    const manager = new ShaderTemplateManager({
        userStore: new UserShaderTemplateStore({ persistence: persistence() }),
    });
    await manager.initialize();

    await expect(manager.renameTemplate(uuid, 'Changed'))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(manager.deleteTemplate(uuid))
        .rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
});

test('manager rejects persisted records conflicting with any supplied system UUID', async () => {
    const customSystem: ShaderTemplate = { ...systemTemplate, uuid: '00000000-0000-4000-8000-000000000099' };
    const store = new UserShaderTemplateStore({
        persistence: persistence([record(customSystem.uuid, 'Conflicting user', 100)]),
    });
    const manager = new ShaderTemplateManager({
        systemTemplates: [customSystem],
        experimentalTemplates: [],
        userStore: store,
    });

    await expect(manager.initialize()).rejects.toThrow(/conflicts with a read-only uuid/);
    expect(manager.listTemplates()).toEqual([{ ...customSystem, source: 'system' }]);
    expect(store.listTemplateRecords()).toEqual([]);
});

test('merges experimental templates between systems and users as read-only entries', async () => {
    const experimental: ShaderTemplate = {
        ...systemTemplate,
        uuid: '00000000-0000-4000-8000-000000000098',
        name: 'Experimental',
    };
    const store = new UserShaderTemplateStore({
        persistence: persistence([record('00000000-0000-4000-8000-000000000010', 'User', 100)]),
    });
    const manager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        experimentalTemplates: [experimental],
        userStore: store,
    });

    await expect(manager.initialize()).resolves.toEqual([
        { ...systemTemplate, source: 'system' },
        { ...experimental, source: 'experimental' },
        {
            uuid: '00000000-0000-4000-8000-000000000010',
            name: 'User',
            shaderSource: 'User source',
            shaderApiVersion: 3,
            source: 'user',
        },
    ]);
    expect(manager.listUserTemplates().map((template) => template.uuid))
        .toEqual(['00000000-0000-4000-8000-000000000010']);
});

test('experimental templates share system protection and UUID reservation', async () => {
    const experimental: ShaderTemplate = {
        ...systemTemplate,
        uuid: '00000000-0000-4000-8000-000000000098',
        name: 'Experimental',
    };
    const store = new UserShaderTemplateStore({ persistence: persistence() });
    const manager = new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        experimentalTemplates: [experimental],
        userStore: store,
        createUuid: () => experimental.uuid,
    });
    await manager.initialize();

    await Promise.all([
        expect(manager.renameTemplate(experimental.uuid, 'Changed')).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError),
        expect(manager.updateTemplate(experimental.uuid, { name: 'Changed' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError),
        expect(manager.overwriteTemplate({ ...experimental, name: 'Changed' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError),
        expect(manager.deleteTemplate(experimental.uuid)).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError),
        expect(manager.createTemplate({ name: 'Conflict', shaderSource: 'source', shaderApiVersion: 3 }))
            .rejects.toThrow(/already exists/),
    ]);

    const conflictingStore = new UserShaderTemplateStore({
        persistence: persistence([record(experimental.uuid, 'Conflicting user', 100)]),
    });
    const conflictingManager = new ShaderTemplateManager({
        experimentalTemplates: [experimental],
        userStore: conflictingStore,
    });
    await expect(conflictingManager.initialize()).rejects.toThrow(/conflicts with a read-only uuid/);
});

test('rejects a uuid shared by the system and experimental catalogues', () => {
    expect(() => new ShaderTemplateManager({
        systemTemplates: [systemTemplate],
        experimentalTemplates: [systemTemplate],
    })).toThrow(/Duplicate experimental shader template uuid/);
});
