// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { ShaderTemplateReadOnlyError, type ShaderTemplate } from './shader-template';
import { ShaderTemplateStore, type ShaderTemplatePersistence } from './shader-template-store';

const systemTemplate: ShaderTemplate = {
    uuid: '00000000-0000-4000-8000-000000000001',
    name: 'Default',
    shaderSource: 'system source',
    shaderApiVersion: 2,
};

function createPersistence(initial: ShaderTemplate[] = []): ShaderTemplatePersistence & { saved: ShaderTemplate[] } {
    let records = initial.map((template) => ({ ...template }));
    return {
        saved: records,
        async loadShaderTemplates() { return records.map((template) => ({ ...template })); },
        async saveShaderTemplates(templates) {
            records = templates.map((template) => ({ ...template }));
            this.saved = records;
        },
    };
}

test('merges systems before users and allows duplicate names', async () => {
    const persistence = createPersistence();
    const uuids = [
        '00000000-0000-4000-8000-000000000010',
        '00000000-0000-4000-8000-000000000011',
    ];
    let nextUuid = 0;
    const store = new ShaderTemplateStore({
        systemTemplates: [systemTemplate],
        persistence,
        createUuid: () => uuids[nextUuid++],
    });
    await store.initialize();
    await store.createTemplate({ name: 'Same', shaderSource: 'one', shaderApiVersion: 2 });
    await store.createTemplate({ name: 'Same', shaderSource: 'two', shaderApiVersion: 2 });

    expect(store.listTemplates().map((template) => template.name)).toEqual(['Default', 'Same', 'Same']);
});

test('system templates reject every mutation path', async () => {
    const store = new ShaderTemplateStore({ systemTemplates: [systemTemplate] });

    await expect(store.renameTemplate(systemTemplate.uuid, 'New')).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.updateTemplate(systemTemplate.uuid, { name: 'New' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.overwriteTemplate({ ...systemTemplate, name: 'New' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.deleteTemplate(systemTemplate.uuid)).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
});

test('failed persistence does not change the in-memory collection', async () => {
    const persistence = createPersistence();
    const store = new ShaderTemplateStore({
        persistence,
        createUuid: () => '00000000-0000-4000-8000-000000000010',
    });
    await store.initialize();
    const before = store.listTemplates();
    vi.spyOn(persistence, 'saveShaderTemplates').mockRejectedValue(new Error('quota exceeded'));

    await expect(store.createTemplate({ name: 'Draft', shaderSource: 'source', shaderApiVersion: 2 }))
        .rejects.toThrow('quota exceeded');
    expect(store.listTemplates()).toEqual(before);
});

test('loading duplicate or system-conflicting users is rejected', async () => {
    const persistence = createPersistence([
        { uuid: '00000000-0000-4000-8000-000000000010', name: 'One', shaderSource: 'one', shaderApiVersion: 2 },
        { uuid: '00000000-0000-4000-8000-000000000010', name: 'Duplicate', shaderSource: 'two', shaderApiVersion: 2 },
    ]);
    const store = new ShaderTemplateStore({ systemTemplates: [systemTemplate], persistence });
    await expect(store.initialize()).rejects.toThrow(/duplicate uuid/);

    const conflicting = createPersistence([{ ...systemTemplate }]);
    const conflictStore = new ShaderTemplateStore({ systemTemplates: [systemTemplate], persistence: conflicting });
    await expect(conflictStore.initialize()).rejects.toThrow(/conflicts with system uuid/);
});
