// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel';
import { STATUS_CLASS, STATUS_FADING_CLASS, STATUS_VISIBLE_CLASS } from './components/feedback/feedback-classes';

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});

function makePanel() {
    const element = document.createElement('div');
    const events = new EventTarget();
    const panel = new PaperStatusPanel(element, events);
    return { element, events, panel };
}

test('complete status stays visible for one second before fading out', async () => {
    vi.useFakeTimers();
    const { element, events } = makePanel();
    expect(element.classList.contains(STATUS_CLASS)).toBe(true);

    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    expect(element.textContent).toBe('正在保存…');
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);

    dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
    expect(element.textContent).toBe('已保存');
    await vi.advanceTimersByTimeAsync(999);
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(180);
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(false);
});

test('destroy unbinds the event producer and cancels the pending completion timer', async () => {
    vi.useFakeTimers();
    const { element, events, panel } = makePanel();

    dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);

    const timerCountBeforeDestroy = vi.getTimerCount();
    expect(timerCountBeforeDestroy).toBe(1);

    panel.destroy();
    expect(vi.getTimerCount()).toBe(timerCountBeforeDestroy - 1);
    expect(element.classList.contains(STATUS_CLASS)).toBe(false);
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(false);

    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    expect(element.textContent).toBe('已保存');

    await vi.advanceTimersByTimeAsync(2000);
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(false);
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(false);
});

test('destroy also cancels a running fade', async () => {
    vi.useFakeTimers();
    const { element, events, panel } = makePanel();

    dispatchPaperStatus(events, { operation: 'load', state: 'running' });
    dispatchPaperStatus(events, { operation: 'load', state: 'failed' });
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(true);

    const timerCountBeforeDestroy = vi.getTimerCount();
    expect(timerCountBeforeDestroy).toBe(1);

    panel.destroy();
    expect(vi.getTimerCount()).toBe(timerCountBeforeDestroy - 1);

    await vi.advanceTimersByTimeAsync(180);
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(false);
});
