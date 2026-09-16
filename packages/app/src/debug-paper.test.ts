// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { installPaperDebugApi, type PaperDebugWindow } from './debug-paper';

const windows: PaperDebugWindow[] = [];

afterEach(() => {
  for (const windowTarget of windows) delete windowTarget.__N1PAPER_DEBUG__;
  windows.length = 0;
});

function makeWindow(): PaperDebugWindow {
  const windowTarget = {} as PaperDebugWindow;
  windows.push(windowTarget);
  return windowTarget;
}

test('installs a development helper that writes invalid bytes after cancelling autosave', async () => {
  const calls: string[] = [];
  const windowTarget = makeWindow();
  const workspace = {
    getCurrentPaperId: vi.fn(() => 'current'),
    savePaper: vi.fn(async (id: string, bytes: Uint8Array) => {
      calls.push(`save:${id}:${bytes[0]}`);
    }),
  };
  const autosave = {
    discardPending: vi.fn(() => calls.push('discard')),
    waitForIdle: vi.fn(async () => { calls.push('idle'); }),
  };
  const remove = installPaperDebugApi({
    enabled: true,
    windowTarget,
    workspace,
    autosave,
    endActiveStroke: vi.fn(() => calls.push('end-stroke')),
    onDeviceLost: vi.fn(),
  });

  await windowTarget.__N1PAPER_DEBUG__!.corruptPaper();

  expect(calls).toEqual(['end-stroke', 'discard', 'idle', 'save:current:0']);
  expect(workspace.savePaper).toHaveBeenCalledWith('current', new Uint8Array([0]));
  remove();
  expect(windowTarget.__N1PAPER_DEBUG__).toBeUndefined();
});

test('simulates device loss through the App-provided terminal handler', async () => {
  const windowTarget = makeWindow();
  const onDeviceLost = vi.fn();
  const remove = installPaperDebugApi({
    enabled: true,
    windowTarget,
    workspace: { getCurrentPaperId: () => 'current', savePaper: vi.fn(async () => undefined) },
    autosave: { discardPending: vi.fn(), waitForIdle: async () => undefined },
    endActiveStroke: vi.fn(),
    onDeviceLost,
  });

  await windowTarget.__N1PAPER_DEBUG__!.simulateDeviceLost();

  expect(onDeviceLost).toHaveBeenCalledOnce();
  remove();
});

test('can corrupt a specified Paper without exporting the runtime Paper', async () => {
  const windowTarget = makeWindow();
  const workspace = {
    getCurrentPaperId: vi.fn(() => 'current'),
    savePaper: vi.fn(async () => undefined),
  };
  const autosave = {
    discardPending: vi.fn(),
    waitForIdle: vi.fn(async () => undefined),
  };
  const endActiveStroke = vi.fn();
  const remove = installPaperDebugApi({
    enabled: true,
    windowTarget,
    workspace,
    autosave,
    endActiveStroke,
    onDeviceLost: vi.fn(),
  });

  await windowTarget.__N1PAPER_DEBUG__!.corruptPaper('other');

  expect(workspace.savePaper).toHaveBeenCalledWith('other', new Uint8Array([0]));
  expect(endActiveStroke).toHaveBeenCalledOnce();
  remove();
});

test('does not expose the helper when development mode is disabled', () => {
  const windowTarget = makeWindow();
  const existingApi = {
    corruptPaper: vi.fn(async () => undefined),
    simulateDeviceLost: vi.fn(),
  };
  windowTarget.__N1PAPER_DEBUG__ = existingApi;

  const remove = installPaperDebugApi({
    enabled: false,
    windowTarget,
    workspace: { getCurrentPaperId: () => 'current', savePaper: vi.fn(async () => undefined) },
    autosave: { discardPending: vi.fn(), waitForIdle: async () => undefined },
    endActiveStroke: vi.fn(),
    onDeviceLost: vi.fn(),
  });

  expect(windowTarget.__N1PAPER_DEBUG__).toBe(existingApi);
  remove();
  expect(windowTarget.__N1PAPER_DEBUG__).toBe(existingApi);
});
