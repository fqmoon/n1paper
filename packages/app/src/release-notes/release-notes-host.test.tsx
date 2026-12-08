// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { APP_VERSION } from '@/app-version';
import { OverlayStackProvider } from '@/components/overlay/OverlayStack';

import { ReleaseNotesHost, type ReleaseNotesController } from './release-notes-host';
import { RELEASE_NOTES_VERSION_STORAGE_KEY } from './previous-version';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  window.localStorage.removeItem(RELEASE_NOTES_VERSION_STORAGE_KEY);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Runs the host's launch timer without waiting on wall-clock time. */
async function flushLaunchTimer() {
  await act(async () => { vi.advanceTimersByTime(0); });
}

function mount(ready: boolean) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  const render = (nextReady: boolean) => act(() => root.render(
    <OverlayStackProvider><ReleaseNotesHost ready={nextReady} /></OverlayStackProvider>,
  ));
  render(ready);
  return {
    render,
    dialog: () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]'),
    destroy: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('waits for the workspace to be ready before announcing a new build', async () => {
  vi.useFakeTimers();
  const host = mount(false);
  try {
    await flushLaunchTimer();
    expect(host.dialog()).toBeNull();
    host.render(true);
    await flushLaunchTimer();
    expect(host.dialog()).not.toBeNull();
    expect(host.dialog()!.textContent).toContain(APP_VERSION);
    expect(host.dialog()!.textContent).not.toContain('之前用的是');
  } finally {
    host.destroy();
  }
});

test('names the version that was used before when one is recorded', async () => {
  vi.useFakeTimers();
  window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, '0.50.0');
  const host = mount(true);
  try {
    await flushLaunchTimer();
    expect(host.dialog()).not.toBeNull();
    expect(host.dialog()!.textContent).toContain('之前用的是 0.50.0');
  } finally {
    host.destroy();
  }
});

test('stays quiet on a launch of the build whose notes were already shown', async () => {
  vi.useFakeTimers();
  window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, APP_VERSION);
  const host = mount(true);
  try {
    await flushLaunchTimer();
    expect(host.dialog()).toBeNull();
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);
  } finally {
    host.destroy();
  }
});

test('announces once under StrictMode double rendering', async () => {
  vi.useFakeTimers();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const write = vi.spyOn(Storage.prototype, 'setItem');
  try {
    act(() => root.render(
      <StrictMode><OverlayStackProvider><ReleaseNotesHost ready /></OverlayStackProvider></StrictMode>,
    ));
    await flushLaunchTimer();
    expect(document.querySelectorAll('[role="dialog"][aria-label="版本说明"]')).toHaveLength(1);
    const writes = write.mock.calls.filter(([key]) => key === RELEASE_NOTES_VERSION_STORAGE_KEY);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.[1]).toBe(APP_VERSION);
  } finally {
    act(() => root.unmount());
    container.remove();
    write.mockRestore();
  }
});

test('records the version only once the panel is shown', async () => {
  vi.useFakeTimers();
  const host = mount(false);
  try {
    await flushLaunchTimer();
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBeNull();
    host.render(true);
    await flushLaunchTimer();
    expect(host.dialog()).not.toBeNull();
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);
  } finally {
    host.destroy();
  }
});

/** Mounts the host with the standing entry's controller attached. */
function mountWithEntry(ready: boolean) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  const controller: { current: ReleaseNotesController | null } = { current: null };
  const render = (nextReady: boolean) => act(() => root.render(
    <OverlayStackProvider><ReleaseNotesHost ref={controller} ready={nextReady} /></OverlayStackProvider>,
  ));
  render(ready);
  return {
    render,
    open: () => act(() => controller.current!.open()),
    dialog: () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]'),
    destroy: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('opens from the standing entry on a launch that stays quiet', async () => {
  vi.useFakeTimers();
  window.localStorage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, APP_VERSION);
  const host = mountWithEntry(true);
  try {
    await flushLaunchTimer();
    expect(host.dialog()).toBeNull();
    host.open();
    expect(host.dialog()).not.toBeNull();
    expect(host.dialog()!.textContent).not.toContain('之前用的是');
  } finally {
    host.destroy();
  }
});

test('the standing entry records the shown version exactly like an announcement', async () => {
  vi.useFakeTimers();
  const host = mountWithEntry(false);
  try {
    await flushLaunchTimer();
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBeNull();
    host.open();
    expect(host.dialog()).not.toBeNull();
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);
  } finally {
    host.destroy();
  }
});

test('a standing entry opened before readiness does not announce twice', async () => {
  vi.useFakeTimers();
  const host = mountWithEntry(false);
  try {
    host.open();
    expect(host.dialog()).not.toBeNull();
    host.render(true);
    await flushLaunchTimer();
    expect(document.querySelectorAll('[role="dialog"][aria-label="版本说明"]')).toHaveLength(1);
  } finally {
    host.destroy();
  }
});

test('does not announce again on the next launch after the panel was dismissed', async () => {
  vi.useFakeTimers();
  const first = mount(true);
  try {
    await flushLaunchTimer();
    expect(first.dialog()).not.toBeNull();
    act(() => first.dialog()!.querySelector<HTMLButtonElement>('button[aria-label="关闭版本说明"]')!.click());
    await vi.waitFor(() => expect(first.dialog()).toBeNull());
  } finally {
    first.destroy();
  }

  const second = mount(true);
  try {
    await flushLaunchTimer();
    expect(second.dialog()).toBeNull();
  } finally {
    second.destroy();
  }
});

test('an error that clears later does not announce again after the panel was dismissed', async () => {
  vi.useFakeTimers();
  const host = mount(true);
  try {
    await flushLaunchTimer();
    expect(host.dialog()).not.toBeNull();
    act(() => host.dialog()!.querySelector<HTMLButtonElement>('button[aria-label="关闭版本说明"]')!.click());
    await vi.waitFor(() => expect(host.dialog()).toBeNull());

    // An inline runtime error and its later clearing flip `ready` back and forth
    // inside one mount; that must not re-arm the announcement.
    host.render(false);
    await flushLaunchTimer();
    host.render(true);
    await flushLaunchTimer();
    expect(host.dialog()).toBeNull();
  } finally {
    host.destroy();
  }
});

test('a standing entry opened before readiness consumes the announcement', async () => {
  vi.useFakeTimers();
  const host = mountWithEntry(false);
  try {
    host.open();
    expect(host.dialog()).not.toBeNull();
    act(() => host.dialog()!.querySelector<HTMLButtonElement>('button[aria-label="关闭版本说明"]')!.click());
    await vi.waitFor(() => expect(host.dialog()).toBeNull());

    host.render(true);
    await flushLaunchTimer();
    expect(host.dialog()).toBeNull();
  } finally {
    host.destroy();
  }
});
