// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Package the exported diagnostic text and hand it to the same download path
 * that Paper export uses. The text goes into a ZIP so a tablet can share or
 * move it as one small file.
 */

import { strToU8, zipSync } from 'fflate';

import { downloadBlob } from '../file/download';

export const DIAGNOSTICS_ARCHIVE_ENTRY = 'diagnostics.txt';

/** Return a filesystem-safe filename for a diagnostics archive download. */
export function makeDiagnosticsFilename(value: Date | number = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  const part = (number: number) => String(number).padStart(2, '0');
  return `n1paper-diagnostics-${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}`
    + `-${part(date.getHours())}${part(date.getMinutes())}.zip`;
}

export function buildDiagnosticsArchive(text: string): Blob {
  return new Blob([zipSync({ [DIAGNOSTICS_ARCHIVE_ENTRY]: strToU8(text) })], { type: 'application/zip' });
}

/** Download the text as a ZIP through the shared download helper. */
export function downloadDiagnostics(text: string, download = downloadBlob): void {
  download(buildDiagnosticsArchive(text), makeDiagnosticsFilename());
}
