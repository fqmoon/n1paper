// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Return a filesystem-safe filename for a Paper download. */
export function makePaperFilename(name: string): string {
    return `${name.replace(/[<>:"/\\|?*]/g, '_')}.n1paper`;
}

/** Derive a Paper name from an imported Paper filename. */
export function makeImportedPaperName(filename: string): string {
    return filename.replace(/\.n1paper$/i, '');
}

/** Read a user-selected browser File as bytes. */
export async function readFileBytes(file: File): Promise<Uint8Array> {
    const buffer = await file.arrayBuffer();
    return new Uint8Array(buffer);
}
