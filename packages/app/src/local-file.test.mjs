// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { downloadBytes, makeImportedPaperName, makePaperFilename, readFileBytes } from './local-file';

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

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

test('downloadBytes writes the expected blob, filename, and releases its URL', async () => {
    vi.useFakeTimers();
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-paper');
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL');
    let clickedAnchor;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
        clickedAnchor = this;
    });

    downloadBytes(new Uint8Array([4, 5, 6]), 'paper.n1paper');

    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    const blob = createObjectUrl.mock.calls[0][0];
    expect(blob.type).toBe('application/octet-stream');
    await expect(blob.arrayBuffer()).resolves.toEqual(new Uint8Array([4, 5, 6]).buffer);
    expect(click).toHaveBeenCalledOnce();
    expect(clickedAnchor.href).toBe('blob:test-paper');
    expect(clickedAnchor.download).toBe('paper.n1paper');
    expect(revokeObjectUrl).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test-paper');
});
