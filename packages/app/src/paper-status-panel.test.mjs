// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel';
import { initLocale } from './i18n/i18n';
import { STATUS_CLASS, STATUS_FADING_CLASS, STATUS_VISIBLE_CLASS } from './components/feedback/feedback-classes';

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});

function makePanel() {
    const element = document.createElement('div');
    const viewLink = document.createElement('div');
    const events = new EventTarget();
    const panel = new PaperStatusPanel({ persistence: element, viewLink }, events);
    return { element, viewLink, events, panel };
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

test('view-link updates replace only their own slot and refresh its lifetime', async () => {
    vi.useFakeTimers();
    const { element, viewLink, events, panel } = makePanel();

    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    dispatchPaperStatus(events, { operation: 'view-link', linked: false });
    expect(element.textContent).toBe('正在保存…');
    expect(viewLink.textContent).toBe('已取消联动：仅移动和缩放当前图层');
    expect(viewLink.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    dispatchPaperStatus(events, { operation: 'view-link', linked: true });
    expect(viewLink.textContent).toBe('已联动：所有图层同步移动和缩放');
    await vi.advanceTimersByTimeAsync(3499);
    expect(viewLink.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(viewLink.classList.contains(STATUS_FADING_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(180);
    expect(viewLink.classList.contains(STATUS_FADING_CLASS)).toBe(false);
    expect(element.textContent).toBe('正在保存…');
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);
    panel.destroy();
});

test('persistence updates and expiry leave the concurrent view-link slot untouched', async () => {
    vi.useFakeTimers();
    const { element, viewLink, events, panel } = makePanel();

    dispatchPaperStatus(events, { operation: 'view-link', linked: false });
    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
    expect(element.textContent).toBe('已保存');
    expect(viewLink.textContent).toBe('已取消联动：仅移动和缩放当前图层');
    await vi.advanceTimersByTimeAsync(1180);
    expect(element.classList.contains(STATUS_VISIBLE_CLASS)).toBe(false);
    expect(element.classList.contains(STATUS_FADING_CLASS)).toBe(false);
    expect(viewLink.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);

    dispatchPaperStatus(events, { operation: 'load', state: 'running' });
    expect(element.textContent).toBe('正在加载…');
    dispatchPaperStatus(events, { operation: 'load', state: 'failed' });
    await vi.advanceTimersByTimeAsync(180);
    expect(viewLink.classList.contains(STATUS_VISIBLE_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(2140);
    expect(viewLink.classList.contains(STATUS_FADING_CLASS)).toBe(true);
    panel.destroy();
    expect(vi.getTimerCount()).toBe(0);
});

test('destroy clears timers in both slots and ignores subsequent events', () => {
    vi.useFakeTimers();
    const { element, viewLink, events, panel } = makePanel();
    dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
    dispatchPaperStatus(events, { operation: 'view-link', linked: false });
    expect(vi.getTimerCount()).toBe(2);
    panel.destroy();
    expect(vi.getTimerCount()).toBe(0);
    for (const slot of [element, viewLink]) {
        expect(slot.classList.contains(STATUS_CLASS)).toBe(false);
        expect(slot.classList.contains(STATUS_VISIBLE_CLASS)).toBe(false);
    }
    dispatchPaperStatus(events, { operation: 'save', state: 'running' });
    dispatchPaperStatus(events, { operation: 'view-link', linked: true });
    expect(element.textContent).toBe('已保存');
    expect(viewLink.textContent).toBe('已取消联动：仅移动和缩放当前图层');
    expect(vi.getTimerCount()).toBe(0);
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

test('英文界面下状态行与联动提示按英文取词', () => {
    const { element, viewLink, events, panel } = makePanel();
    try {
        // The language is a startup parameter: fixing it here is the path a reload takes.
        initLocale(null, ['en-US']);

        dispatchPaperStatus(events, { operation: 'save', state: 'running' });
        expect(element.textContent).toBe('Saving…');
        dispatchPaperStatus(events, { operation: 'save', state: 'complete' });
        expect(element.textContent).toBe('Saved');
        dispatchPaperStatus(events, { operation: 'load', state: 'running' });
        expect(element.textContent).toBe('Loading…');
        dispatchPaperStatus(events, { operation: 'load', state: 'complete' });
        expect(element.textContent).toBe('Loaded');

        dispatchPaperStatus(events, { operation: 'view-link', linked: true });
        expect(viewLink.textContent).toBe('Linked: every Layer moves and zooms with this one');
        dispatchPaperStatus(events, { operation: 'view-link', linked: false });
        expect(viewLink.textContent).toBe('Unlinked: only the current Layer moves and zooms');
        expect(`${element.textContent}${viewLink.textContent}`).not.toMatch(/[\u3400-\u9fff]/);
    } finally {
        initLocale(null, ['zh-CN']);
        panel.destroy();
    }
});
