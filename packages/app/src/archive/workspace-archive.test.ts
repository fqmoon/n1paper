// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import type { DatabaseDump } from '../storage/indexed-db';
import { createWorkspaceArchive, createWorkspaceManifest, encodeStoreJsonl } from './workspace-archive';

test('encodes JSONL records independently, including Unicode and embedded newlines', () => {
    const jsonl = encodeStoreJsonl([
        { key: 'paper-1', value: { name: '笔记\n第一行' } },
        { key: 'paper-2', value: { name: 'Résumé' } },
    ]);

    expect(jsonl.split('\n').filter(Boolean).map((line) => JSON.parse(line))).toEqual([
        { key: 'paper-1', value: { name: '笔记\n第一行' } },
        { key: 'paper-2', value: { name: 'Résumé' } },
    ]);
    expect(encodeStoreJsonl([])).toBe('');
});

test('creates a ZIP with JSONL stores and raw paper-data files', async () => {
    const dump: DatabaseDump = {
        version: 2,
        stores: [
            { name: 'paper-metadata', records: [{ key: 'paper-1', value: { name: 'Paper 1', updatedAt: 123 } }] },
            { name: 'paper-data', records: [{ key: 'paper-1', value: new Uint8Array([1, 2, 3]).buffer }] },
            { name: 'workspace', records: [] },
        ],
    };

    const files = unzipSync(new Uint8Array(await createWorkspaceArchive(dump).arrayBuffer()));
    const manifest = JSON.parse(strFromU8(files['manifest.json']));
    expect(manifest).toMatchObject({
        format: 'n1paper-workspace',
        formatVersion: 1,
        databaseVersion: 2,
    });
    expect(JSON.parse(strFromU8(files['paper-metadata.jsonl']))).toEqual({
        key: 'paper-1', value: { name: 'Paper 1', updatedAt: 123 },
    });
    expect(strFromU8(files['workspace.jsonl'])).toBe('');
    expect(files['paper-data/']).toEqual(new Uint8Array());
    expect(files['paper-data/paper-1.n1paper']).toEqual(new Uint8Array([1, 2, 3]));
});

test('keeps an empty paper-data store as an archive directory', async () => {
    const files = unzipSync(new Uint8Array(await createWorkspaceArchive({
        version: 2,
        stores: [{ name: 'paper-data', records: [] }],
    }).arrayBuffer()));

    expect(files['paper-data/']).toEqual(new Uint8Array());
});

test('adds an ISO timestamp to the minimal manifest', () => {
    expect(JSON.parse(createWorkspaceManifest(2, new Date('2026-08-27T14:00:00.000Z')))).toEqual({
        format: 'n1paper-workspace',
        formatVersion: 1,
        databaseVersion: 2,
        exportedAt: '2026-08-27T14:00:00.000Z',
    });
});
