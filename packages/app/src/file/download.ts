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

/** Download binary data using the browser's standard download mechanism. */
export function downloadBytes(bytes: Uint8Array | ArrayBuffer, filename: string): void {
    downloadBlob(new Blob([asBlobPart(bytes)], { type: 'application/octet-stream' }), filename);
}
