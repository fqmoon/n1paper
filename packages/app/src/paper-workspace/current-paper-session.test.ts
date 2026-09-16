// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

import { CurrentPaperSession } from './current-paper-session';

function makePaper() {
  return {
    isStrokeActive: false,
    exportPaperFile: vi.fn(() => new Uint8Array([1, 2, 3])),
  };
}

test('notifies subscribers when the runtime binding changes', () => {
  const session = new CurrentPaperSession({ paper: makePaper(), persistence: { savePaper: vi.fn(async () => undefined) } });
  const states: Array<string | null> = [];
  const unsubscribe = session.subscribe(() => states.push(session.currentPaperId));

  session.bind('paper-a');
  session.beginTransition();
  session.bind('paper-b');
  unsubscribe();
  session.unbind();

  expect(states).toEqual([null, 'paper-a', null, 'paper-b']);
});

test('does not save until the runtime is bound to a Paper ID', async () => {
  const paper = makePaper();
  const savePaper = vi.fn(async () => undefined);
  const session = new CurrentPaperSession({ paper, persistence: { savePaper } });

  await expect(session.saveCurrentPaper()).resolves.toBe('unavailable');
  expect(paper.exportPaperFile).not.toHaveBeenCalled();
  expect(savePaper).not.toHaveBeenCalled();

  session.bind('paper-a');
  await expect(session.saveCurrentPaper()).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledWith('paper-a', new Uint8Array([1, 2, 3]));
});

test('does not export or save while the runtime is transitioning', async () => {
  const paper = makePaper();
  const savePaper = vi.fn(async () => undefined);
  const session = new CurrentPaperSession({ paper, persistence: { savePaper } });
  session.bind('paper-a');
  session.beginTransition();

  await expect(session.saveCurrentPaper()).resolves.toBe('deferred');
  expect(paper.exportPaperFile).not.toHaveBeenCalled();
  expect(savePaper).not.toHaveBeenCalled();
});

test('captures the bound ID and runtime bytes before persistence yields', async () => {
  const paper = makePaper();
  let releaseSave!: () => void;
  const saveStarted = new Promise<void>((resolve) => { releaseSave = resolve; });
  const savePaper = vi.fn(async (_id: string, _bytes: Uint8Array) => saveStarted);
  const session = new CurrentPaperSession({ paper, persistence: { savePaper } });
  session.bind('paper-a');

  const saving = session.saveCurrentPaper();
  expect(savePaper).toHaveBeenCalledWith('paper-a', new Uint8Array([1, 2, 3]));
  session.beginTransition();
  releaseSave();

  await expect(saving).resolves.toBe('saved');
  expect(savePaper).toHaveBeenCalledOnce();
});

test('defers while a stroke is active without exporting the runtime', async () => {
  const paper = makePaper();
  paper.isStrokeActive = true;
  const savePaper = vi.fn(async () => undefined);
  const session = new CurrentPaperSession({ paper, persistence: { savePaper } });
  session.bind('paper-a');

  await expect(session.saveCurrentPaper()).resolves.toBe('deferred');
  expect(paper.exportPaperFile).not.toHaveBeenCalled();
  expect(savePaper).not.toHaveBeenCalled();
});
