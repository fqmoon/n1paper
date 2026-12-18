// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { strFromU8, unzipSync } from 'fflate';
import { expect, test, vi } from 'vitest';

import {
  DIAGNOSTICS_ARCHIVE_ENTRY,
  buildDiagnosticsArchive,
  downloadDiagnostics,
  makeDiagnosticsFilename,
} from './app-diagnostics-archive';

test('names the archive with the export time', () => {
  const name = makeDiagnosticsFilename(new Date(2026, 0, 2, 3, 4));
  expect(name).toBe('n1paper-diagnostics-20260102-0304.zip');
});

test('packages the text as one entry inside a zip', async () => {
  const text = 'n1paper diagnostics\n[+0.000s] [log] hello\n';
  const blob = buildDiagnosticsArchive(text);
  expect(blob.type).toBe('application/zip');

  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  expect(Object.keys(files)).toEqual([DIAGNOSTICS_ARCHIVE_ENTRY]);
  expect(strFromU8(files[DIAGNOSTICS_ARCHIVE_ENTRY])).toBe(text);
});

test('hands the archive to the shared download helper', () => {
  const download = vi.fn();
  downloadDiagnostics('body', download);

  expect(download).toHaveBeenCalledTimes(1);
  const [blob, filename] = download.mock.calls[0];
  expect(blob).toBeInstanceOf(Blob);
  expect(filename).toMatch(/^n1paper-diagnostics-\d{8}-\d{4}\.zip$/);
});
