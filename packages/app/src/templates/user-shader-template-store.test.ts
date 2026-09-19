// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { type ShaderTemplateRecord } from './shader-template';
import {
    UserShaderTemplateStore,
    type UserShaderTemplatePersistence,
} from './user-shader-template-store';

function record(uuid: string, name: string, createdAt: number, shaderApiVersion = 3): ShaderTemplateRecord {
    return {
        uuid,
        name,
        shaderSource: `${name} source`,
        shaderApiVersion,
        createdAt,
    };
}

function createPersistence(initial: ShaderTemplateRecord[] = []): UserShaderTemplatePersistence & { saved: ShaderTemplateRecord[] } {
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

test('supports user template CRUD with the corresponding persistence operations', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
    ]);
    const insert = vi.spyOn(persistence, 'insertShaderTemplate');
    const replace = vi.spyOn(persistence, 'replaceShaderTemplate');
    const store = new UserShaderTemplateStore({
        persistence,
        createUuid: () => '00000000-0000-4000-8000-000000000011',
        now: () => 200,
    });
    await store.initialize();

    await store.createTemplate({ name: 'Created', shaderSource: 'created source', shaderApiVersion: 3 });
    await store.renameTemplate('00000000-0000-4000-8000-000000000010', 'Renamed');
    await store.updateTemplate('00000000-0000-4000-8000-000000000010', { shaderSource: 'updated source' });
    await store.overwriteTemplate(record('00000000-0000-4000-8000-000000000010', 'Overwritten', 999));
    await store.deleteTemplate('00000000-0000-4000-8000-000000000011');

    expect(insert).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(3);
    expect(insert).toHaveBeenCalledWith({
        ...record('00000000-0000-4000-8000-000000000011', 'Created', 200),
        shaderSource: 'created source',
    });
    expect(replace.mock.calls.map(([template]) => template.createdAt)).toEqual([100, 100, 100]);
    expect(store.listUserTemplates()).toEqual([{
        uuid: '00000000-0000-4000-8000-000000000010',
        name: 'Overwritten',
        shaderSource: 'Overwritten source',
        shaderApiVersion: 3,
    }]);
    expect(persistence.saved).toEqual([record('00000000-0000-4000-8000-000000000010', 'Overwritten', 100)]);
});

test('retains and rewrites legacy v2 records without conversion', async () => {
    const legacy = record('00000000-0000-4000-8000-000000000010', 'Legacy', 100, 2);
    const persistence = createPersistence([legacy]);
    const store = new UserShaderTemplateStore({ persistence });
    await store.initialize();

    await expect(store.updateTemplate(legacy.uuid, { shaderSource: 'rewritten' })).resolves.toEqual({
        uuid: legacy.uuid,
        name: legacy.name,
        shaderSource: 'rewritten',
        shaderApiVersion: 2,
    });
    await expect(store.overwriteTemplate({ ...legacy, shaderSource: 'overwritten' })).resolves.toEqual({
        uuid: legacy.uuid,
        name: legacy.name,
        shaderSource: 'overwritten',
        shaderApiVersion: 2,
    });
    expect(persistence.saved).toEqual([{ ...legacy, shaderSource: 'overwritten' }]);
});

test('failed persistence does not change the corresponding in-memory record', async () => {
    const persistence = createPersistence();
    const store = new UserShaderTemplateStore({
        persistence,
        createUuid: () => '00000000-0000-4000-8000-000000000010',
        now: () => 100,
    });
    await store.initialize();
    const before = store.listTemplates();
    vi.spyOn(persistence, 'insertShaderTemplate').mockRejectedValue(new Error('quota exceeded'));

    await expect(store.createTemplate({ name: 'Draft', shaderSource: 'source', shaderApiVersion: 3 }))
        .rejects.toThrow('quota exceeded');
    expect(store.listTemplates()).toEqual(before);
});

test('updates preserve creation time and delete only the requested user record', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
        record('00000000-0000-4000-8000-000000000011', 'Two', 200),
    ]);
    const store = new UserShaderTemplateStore({ persistence, now: () => 300 });
    await store.initialize();

    await store.renameTemplate('00000000-0000-4000-8000-000000000010', 'Renamed');
    await store.deleteTemplate('00000000-0000-4000-8000-000000000011');

    expect(store.listUserTemplates()).toEqual([{
        uuid: '00000000-0000-4000-8000-000000000010',
        name: 'Renamed',
        shaderSource: 'One source',
        shaderApiVersion: 3,
    }]);
    expect(persistence.saved).toEqual([{
        ...record('00000000-0000-4000-8000-000000000010', 'One', 100),
        name: 'Renamed',
    }]);
});

test('overlapping user creations merge into the current directory', async () => {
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
    const store = new UserShaderTemplateStore({
        persistence,
        createUuid: () => uuids[nextUuid++],
        now: () => 100,
    });
    await store.initialize();

    const first = store.createTemplate({ name: 'One', shaderSource: 'one', shaderApiVersion: 3 });
    const second = store.createTemplate({ name: 'Two', shaderSource: 'two', shaderApiVersion: 3 });
    await Promise.resolve();
    expect(pending).toHaveLength(2);

    pending[1].resolve();
    await second;
    pending[0].resolve();
    await first;

    expect(new Set(store.listUserTemplates().map((template) => template.uuid))).toEqual(new Set(uuids));
});

test('rejects duplicate user UUIDs loaded from persistence', async () => {
    const persistence = createPersistence([
        record('00000000-0000-4000-8000-000000000010', 'One', 100),
        record('00000000-0000-4000-8000-000000000010', 'Duplicate', 200),
    ]);
    const store = new UserShaderTemplateStore({ persistence });

    await expect(store.initialize()).rejects.toThrow(/duplicate uuid/i);
});

test('rejects non-canonical UUIDs loaded from persistence', async () => {
    const persistence = createPersistence([
        record('0000000A-0000-4000-8000-000000000010', 'Uppercase', 100),
    ]);
    const store = new UserShaderTemplateStore({ persistence });

    await expect(store.initialize()).rejects.toThrow(/canonical UUID/i);
});
