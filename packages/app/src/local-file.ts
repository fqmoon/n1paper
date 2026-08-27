// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

function asBlobPart(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
    if (bytes instanceof ArrayBuffer) return bytes;
    if (bytes instanceof Uint8Array) {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return copy.buffer;
    }
    throw new TypeError('bytes must be Uint8Array or ArrayBuffer');
}

/** Return a filesystem-safe filename for a Paper download. */
export function makePaperFilename(name: string): string {
    return `${name.replace(/[<>:"/\\|?*]/g, '_')}.n1paper`;
}

/** Return a filesystem-safe filename for a Workspace archive download. */
export function makeWorkspaceFilename(value: Date | number = new Date()): string {
    const date = value instanceof Date ? value : new Date(value);
    const part = (number: number) => String(number).padStart(2, '0');
    return `n1paper-workspace-${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}-${part(date.getHours())}${part(date.getMinutes())}.n1workspace`;
}

/** Derive a Paper name from an imported Paper filename. */
export function makeImportedPaperName(filename: string): string {
    return filename.replace(/\.n1paper$/i, '');
}

/** Download binary data using the browser's standard download mechanism. */
export function downloadBytes(bytes: Uint8Array | ArrayBuffer, filename: string): void {
    const blob = new Blob([asBlobPart(bytes)], { type: 'application/octet-stream' });
    downloadBlob(blob, filename);
}

/** Download a Blob using the browser's standard download mechanism. */
export function downloadBlob(blob: Blob, filename: string): void {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

/** Read a user-selected browser File as bytes. */
export async function readFileBytes(file: File): Promise<Uint8Array> {
    const buffer = await file.arrayBuffer();
    return new Uint8Array(buffer);
}
