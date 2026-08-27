// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { makeImportedPaperName, makePaperFilename, readFileBytes } from './paper-file';

test('readFileBytes returns the selected file contents as Uint8Array', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'paper.n1paper');

    await expect(readFileBytes(file)).resolves.toEqual(new Uint8Array([1, 2, 3]));
});

test('readFileBytes propagates read failures', async () => {
    const failure = new Error('read failed');
    const file = { arrayBuffer: () => Promise.reject(failure) };

    await expect(readFileBytes(file)).rejects.toBe(failure);
});

test('makePaperFilename appends the Paper extension and sanitizes invalid characters', () => {
    expect(makePaperFilename('Meeting notes')).toBe('Meeting notes.n1paper');
    expect(makePaperFilename('A<B>:"/\\|?*')).toBe('A_B________.n1paper');
});

test('makeImportedPaperName removes the Paper extension case-insensitively', () => {
    expect(makeImportedPaperName('meeting-note.n1paper')).toBe('meeting-note');
    expect(makeImportedPaperName('MEETING.N1PAPER')).toBe('MEETING');
});
