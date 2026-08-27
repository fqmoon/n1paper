// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { downloadBytes } from './download';

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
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
