// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel.js';

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});

test('complete status stays visible for one second before fading out', async () => {
    vi.useFakeTimers();
    const element = document.createElement('div');
    const events = new EventTarget();
    new PaperStatusPanel(element, events);

    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    expect(element.textContent).toBe('正在保存…');
    expect(element.classList.contains('is-visible')).toBe(true);

    dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
    expect(element.textContent).toBe('已保存');
    await vi.advanceTimersByTimeAsync(999);
    expect(element.classList.contains('is-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(element.classList.contains('is-fading')).toBe(true);
    await vi.advanceTimersByTimeAsync(180);
    expect(element.classList.contains('is-fading')).toBe(false);
});
