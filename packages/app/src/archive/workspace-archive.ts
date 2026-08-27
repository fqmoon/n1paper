// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { strToU8, zipSync } from 'fflate';
import type { DatabaseDump, StoreDumpRecord } from '../storage/indexed-db';

const BINARY_STORE_NAME = 'paper-data';
const TYPE_TAG = '$n1paperArchiveType';

/** Return a filesystem-safe filename for a Workspace archive download. */
export function makeWorkspaceFilename(value: Date | number = new Date()): string {
    const date = value instanceof Date ? value : new Date(value);
    const part = (number: number) => String(number).padStart(2, '0');
    return `n1paper-workspace-${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}-${part(date.getHours())}${part(date.getMinutes())}.n1workspace`;
}

function bytesToBase64(bytes: Uint8Array): string {
    let text = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(text);
}

function encodeJsonValue(value: unknown, ancestors = new Set<object>()): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : { [TYPE_TAG]: 'number', value: String(value) };
    }
    if (typeof value === 'bigint') return { [TYPE_TAG]: 'bigint', value: String(value) };
    if (typeof value === 'undefined') return { [TYPE_TAG]: 'undefined' };
    if (typeof value === 'function' || typeof value === 'symbol') {
        throw new TypeError(`Cannot encode ${typeof value} in a Workspace archive`);
    }
    if (value instanceof Date) return { [TYPE_TAG]: 'date', value: value.toISOString() };
    if (value instanceof ArrayBuffer) {
        return { [TYPE_TAG]: 'array-buffer', base64: bytesToBase64(new Uint8Array(value)) };
    }
    if (ArrayBuffer.isView(value)) {
        return {
            [TYPE_TAG]: 'typed-array',
            type: value.constructor.name,
            base64: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)),
        };
    }
    if (typeof value !== 'object') throw new TypeError('Cannot encode Workspace archive value');
    if (ancestors.has(value)) throw new TypeError('Cannot encode cyclic Workspace archive value');
    ancestors.add(value);
    try {
        if (Array.isArray(value)) return value.map((item) => encodeJsonValue(item, ancestors));
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) {
            throw new TypeError(`Cannot encode ${value.constructor.name} in a Workspace archive`);
        }
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeJsonValue(item, ancestors)]));
    } finally {
        ancestors.delete(value);
    }
}

/** Encode one non-binary object store as newline-delimited JSON records. */
export function encodeStoreJsonl(records: StoreDumpRecord[]): string {
    if (records.length === 0) return '';
    return `${records.map((record) => JSON.stringify({
        key: encodeJsonValue(record.key),
        value: encodeJsonValue(record.value),
    })).join('\n')}\n`;
}

export function createWorkspaceManifest(databaseVersion: number, exportedAt = new Date()): string {
    return JSON.stringify({
        format: 'n1paper-workspace',
        formatVersion: 1,
        databaseVersion,
        exportedAt: exportedAt.toISOString(),
    }, null, 2);
}

function paperFileBytes(record: StoreDumpRecord): Uint8Array {
    if (typeof record.key !== 'string' || record.key.length === 0) {
        throw new TypeError('paper-data records must have non-empty string keys');
    }
    if (!(record.value instanceof ArrayBuffer)) {
        throw new TypeError('paper-data records must contain ArrayBuffer values');
    }
    return new Uint8Array(record.value.slice(0));
}

/** Package a complete IndexedDB dump as a Workspace Archive v1 ZIP Blob. */
export function createWorkspaceArchive(dump: DatabaseDump): Blob {
    const files: Record<string, Uint8Array> = {
        'manifest.json': strToU8(createWorkspaceManifest(dump.version)),
    };
    for (const store of dump.stores) {
        if (store.name === BINARY_STORE_NAME) {
            // Preserve an empty binary store as a directory entry in the archive.
            files[`${BINARY_STORE_NAME}/`] = new Uint8Array();
            for (const record of store.records) {
                files[`${BINARY_STORE_NAME}/${record.key}.n1paper`] = paperFileBytes(record);
            }
        } else files[`${store.name}.jsonl`] = strToU8(encodeStoreJsonl(store.records));
    }
    return new Blob([zipSync(files)], { type: 'application/zip' });
}
