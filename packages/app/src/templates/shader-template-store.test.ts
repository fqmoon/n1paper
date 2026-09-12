// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { ShaderTemplateReadOnlyError, type ShaderTemplate, type ShaderTemplateRecord } from './shader-template';
import { ShaderTemplateStore, type ShaderTemplatePersistence } from './shader-template-store';

const systemTemplate: ShaderTemplate = {
    uuid: '00000000-0000-4000-8000-000000000001',
    name: 'Default',
    shaderSource: 'system source',
    shaderApiVersion: 2,
};

function record(uuid: string, name: string, createdAt: number): ShaderTemplateRecord {
    return {
        uuid,
        name,
        shaderSource: `${name} source`,
        shaderApiVersion: 2,
        createdAt,
    };
}

function createPersistence(initial: ShaderTemplateRecord[] = []): ShaderTemplatePersistence & { saved: ShaderTemplateRecord[] } {
    let records = initial.map((template) => ({ ...template }));
    return {
        saved: records,
        async listShaderTemplates() {
            return records.map((template) => ({ ...template }));
        },
        async insertShaderTemplate(template) {
            if (records.some((candidate) => candidate.uuid === template.uuid)) {
                throw new Error(`duplicate uuid: ${template.uuid}`);
            }
            records = [...records, { ...template }];
            this.saved = records.map((candidate) => ({ ...candidate }));
        },
        async replaceShaderTemplate(template) {
            if (!records.some((candidate) => candidate.uuid === template.uuid)) {
                throw new Error(`missing uuid: ${template.uuid}`);
            }
            records = records.map((candidate) => candidate.uuid === template.uuid ? { ...template } : candidate);
            this.saved = records.map((candidate) => ({ ...candidate }));
        },
        async deleteShaderTemplate(uuid) {
            records = records.filter((template) => template.uuid !== uuid);
            this.saved = records.map((candidate) => ({ ...candidate }));
        },
    };
}

test('merges systems before users and orders users by creation time', async () => {
    const persistence = createPersistence();
    const uuids = [
        '00000000-0000-4000-8000-000000000010',
        '00000000-0000-4000-8000-000000000011',
    ];
    let nextUuid = 0;
    let now = 100;
    const store = new ShaderTemplateStore({
        systemTemplates: [systemTemplate],
        persistence,
        createUuid: () => uuids[nextUuid++],
        now: () => now,
    });
    await store.initialize();
    await store.createTemplate({ name: 'Same', shaderSource: 'one', shaderApiVersion: 2 });
    now = 200;
    await store.createTemplate({ name: 'Same', shaderSource: 'two', shaderApiVersion: 2 });

    expect(store.listTemplates().map((template) => template.name)).toEqual(['Default', 'Same', 'Same']);
    expect(persistence.saved.map((template) => template.createdAt)).toEqual([100, 200]);
});

test('uses UUID as a stable tie-break for equal creation times', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000011', 'Later UUID', 100),
        record('00000000-0000-4000-8000-000000000010', 'Earlier UUID', 100),
    ]);
    const store = new ShaderTemplateStore({ persistence });

    await store.initialize();

    expect(store.listUserTemplates().map((template) => template.uuid)).toEqual([
        '00000000-0000-4000-8000-000000000010',
        '00000000-0000-4000-8000-000000000011',
    ]);
});

test('system templates reject every mutation path', async () => {
    const store = new ShaderTemplateStore({ systemTemplates: [systemTemplate] });

    await expect(store.renameTemplate(systemTemplate.uuid, 'New')).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.updateTemplate(systemTemplate.uuid, { name: 'New' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.overwriteTemplate({ ...systemTemplate, name: 'New' })).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
    await expect(store.deleteTemplate(systemTemplate.uuid)).rejects.toBeInstanceOf(ShaderTemplateReadOnlyError);
});

test('failed persistence does not change the corresponding in-memory record', async () => {
    const persistence = createPersistence();
    const store = new ShaderTemplateStore({
        persistence,
        createUuid: () => '00000000-0000-4000-8000-000000000010',
        now: () => 100,
    });
    await store.initialize();
    const before = store.listTemplates();
    vi.spyOn(persistence, 'insertShaderTemplate').mockRejectedValue(new Error('quota exceeded'));

    await expect(store.createTemplate({ name: 'Draft', shaderSource: 'source', shaderApiVersion: 2 }))
        .rejects.toThrow('quota exceeded');
    expect(store.listTemplates()).toEqual(before);
});

test('uses insert for creation and replace for every update path', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
    ]);
    const insert = vi.spyOn(persistence, 'insertShaderTemplate');
    const replace = vi.spyOn(persistence, 'replaceShaderTemplate');
    const store = new ShaderTemplateStore({
        persistence,
        createUuid: () => '00000000-0000-4000-8000-000000000011',
        now: () => 200,
    });
    await store.initialize();

    await store.createTemplate({ name: 'Created', shaderSource: 'created source', shaderApiVersion: 2 });
    await store.renameTemplate('00000000-0000-4000-8000-000000000010', 'Renamed');
    await store.updateTemplate('00000000-0000-4000-8000-000000000010', { shaderSource: 'updated source' });
    await store.overwriteTemplate(record('00000000-0000-4000-8000-000000000010', 'Overwritten', 999));

    expect(insert).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(3);
    expect(insert).toHaveBeenCalledWith({
        ...record('00000000-0000-4000-8000-000000000011', 'Created', 200),
        shaderSource: 'created source',
    });
    expect(replace.mock.calls.map(([template]) => template.createdAt)).toEqual([100, 100, 100]);
});

test('updates preserve creation time and delete only the requested record', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
        record('00000000-0000-4000-8000-000000000011', 'Two', 200),
    ]);
    const store = new ShaderTemplateStore({ persistence, now: () => 300 });
    await store.initialize();

    await store.renameTemplate('00000000-0000-4000-8000-000000000010', 'Renamed');
    await store.deleteTemplate('00000000-0000-4000-8000-000000000011');

    expect(store.listUserTemplates()).toEqual([{
        uuid: '00000000-0000-4000-8000-000000000010',
        name: 'Renamed',
        shaderSource: 'One source',
        shaderApiVersion: 2,
    }]);
    expect(persistence.saved).toEqual([{
        ...record('00000000-0000-4000-8000-000000000010', 'One', 100),
        name: 'Renamed',
    }]);
});

test('overlapping writes for different UUIDs merge into the current directory', async () => {
    const persistence = createPersistence();
    const pending: Array<{
        template: ShaderTemplateRecord;
        resolve: () => void;
    }> = [];
    const insertShaderTemplate = vi.fn((template: ShaderTemplateRecord) => new Promise<void>((resolve) => {
        pending.push({ template: { ...template }, resolve });
    }));
    persistence.insertShaderTemplate = insertShaderTemplate;

    const uuids = [
        '00000000-0000-4000-8000-000000000010',
        '00000000-0000-4000-8000-000000000011',
    ];
    let nextUuid = 0;
    const store = new ShaderTemplateStore({
        persistence,
        createUuid: () => uuids[nextUuid++],
        now: () => 100,
    });
    await store.initialize();

    const first = store.createTemplate({ name: 'One', shaderSource: 'one', shaderApiVersion: 2 });
    const second = store.createTemplate({ name: 'Two', shaderSource: 'two', shaderApiVersion: 2 });
    await Promise.resolve();
    expect(pending).toHaveLength(2);

    pending[1].resolve();
    await second;
    pending[0].resolve();
    await first;

    expect(store.listUserTemplates().map((template) => template.uuid)).toEqual(uuids);
});

test('loading duplicate or system-conflicting users is rejected', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
        record('00000000-0000-4000-8000-000000000010', 'Duplicate', 200),
    ]);
    const store = new ShaderTemplateStore({ systemTemplates: [systemTemplate], persistence });
    await expect(store.initialize()).rejects.toThrow(/duplicate uuid/i);

    const conflicting = createPersistence([{
        ...systemTemplate,
        createdAt: 100,
    }]);
    const conflictStore = new ShaderTemplateStore({ systemTemplates: [systemTemplate], persistence: conflicting });
    await expect(conflictStore.initialize()).rejects.toThrow(/conflicts with system uuid/);
});
