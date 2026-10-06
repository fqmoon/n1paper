// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi, type Mock } from 'vitest';

import { ShaderEditorSession } from './shader-editor-session';

const target = { paperId: 'paper-1', layerId: 'layer-1' };

let confirmDiscard: Mock<(message: string) => boolean>;

function createSession() {
  confirmDiscard = vi.fn(() => false);
  return new ShaderEditorSession({
    confirmDiscard,
    onApply: vi.fn(),
  });
}

afterEach(() => vi.restoreAllMocks());

test('discards an invalidated draft without confirmation', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  session.discard();

  expect(session.getSnapshot()).toEqual({ target: null, draft: '', committedSource: '' });
  expect(confirmDiscard).not.toHaveBeenCalled();
});

test('closes clean drafts without confirmation', () => {
  const session = createSession();
  session.open(target, 'source');

  expect(session.requestClose()).toBe(true);
  expect(session.getSnapshot().target).toBeNull();
  expect(confirmDiscard).not.toHaveBeenCalled();
});

test('keeps a dirty draft when close confirmation is declined', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(session.requestClose()).toBe(false);
  expect(session.getSnapshot()).toMatchObject({ target, draft: 'edited', committedSource: 'source' });
  expect(confirmDiscard).toHaveBeenCalledOnce();
});

test('discards a dirty draft only after close confirmation', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');
  confirmDiscard.mockReturnValue(true);

  expect(session.requestClose()).toBe(true);
  expect(session.getSnapshot().target).toBeNull();
  expect(session.getSnapshot().draft).toBe('');
});

test('does not overwrite a live draft when reopening the same target', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(session.open(target, 'new source')).toBe(true);
  expect(session.getSnapshot().draft).toBe('edited');
  expect(confirmDiscard).not.toHaveBeenCalled();
});

test('uses the newly supplied source after close instead of retaining the prior session', () => {
  const session = createSession();
  session.open(target, 'first source');
  session.changeDraft('old draft');
  confirmDiscard.mockReturnValue(true);

  expect(session.requestClose()).toBe(true);
  expect(session.open(target, 'new source')).toBe(true);
  expect(session.getSnapshot()).toMatchObject({ target, draft: 'new source', committedSource: 'new source' });
});

test('keeps its target fixed for the open modal session', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(session.open({ paperId: 'paper-1', layerId: 'layer-2' }, 'other')).toBe(false);
  expect(session.getSnapshot().target).toEqual(target);
  expect(session.getSnapshot().draft).toBe('edited');
  expect(confirmDiscard).not.toHaveBeenCalled();
});

test('captures the current draft as a standalone template snapshot', () => {
  const onSaveTemplate = vi.fn();
  const session = new ShaderEditorSession({ onSaveTemplate });
  session.open(target, 'source');
  session.changeDraft('edited');

  const snapshot = session.saveAsTemplate(3);
  expect(snapshot).toEqual({ shaderSource: 'edited', shaderApiVersion: 3 });
  expect(onSaveTemplate).toHaveBeenCalledWith(snapshot);
  expect(Object.isFrozen(snapshot)).toBe(true);

  session.changeDraft('changed while naming');
  expect(snapshot).toEqual({ shaderSource: 'edited', shaderApiVersion: 3 });
});

test('captures a legacy v2 template snapshot without conversion', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(session.saveAsTemplate(2)).toEqual({ shaderSource: 'edited', shaderApiVersion: 2 });
});

test('resets an open draft and baseline to the supplied source', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  session.reset('external source');

  expect(session.getSnapshot()).toMatchObject({ target, draft: 'external source', committedSource: 'external source' });
  expect(session.hasUnsavedChanges).toBe(false);
});

test('reset is a no-op when no session is open', () => {
  const session = createSession();
  const listener = vi.fn();
  session.subscribe(listener);

  session.reset('external source');

  expect(session.getSnapshot()).toEqual({ target: null, draft: '', committedSource: '' });
  expect(listener).not.toHaveBeenCalled();
});

test('apply updates the dirty baseline after synchronous apply succeeds', async () => {
  const onApply = vi.fn();
  const session = new ShaderEditorSession({ onApply });
  session.open(target, 'source');
  session.changeDraft('edited');
  await session.apply('edited');

  expect(session.hasUnsavedChanges).toBe(false);
  expect(onApply).toHaveBeenCalledWith('edited', target);
});

test('waits for an asynchronous apply before updating the baseline', async () => {
  let resolveApply!: () => void;
  const onApply = vi.fn(() => new Promise<void>((resolve) => { resolveApply = resolve; }));
  const session = new ShaderEditorSession({ onApply });
  session.open(target, 'source');
  session.changeDraft('edited');

  const applyPromise = session.apply('edited');
  expect(session.getSnapshot()).toMatchObject({ draft: 'edited', committedSource: 'source' });
  expect(session.hasUnsavedChanges).toBe(true);

  resolveApply();
  await applyPromise;

  expect(session.hasUnsavedChanges).toBe(false);
  expect(session.getSnapshot()).toMatchObject({ draft: 'edited', committedSource: 'edited' });
  expect(onApply).toHaveBeenCalledWith('edited', target);
});

test('preserves the draft and baseline and exposes an asynchronous apply failure to the window', async () => {
  const onApply = vi.fn(async () => { throw new Error('compile failed'); });
  const session = new ShaderEditorSession({ confirmDiscard: vi.fn(() => true), onApply });
  session.open(target, 'source');
  session.changeDraft('edited');

  await expect(session.apply('edited')).rejects.toThrow('compile failed');
  expect(session.getSnapshot()).toMatchObject({ draft: 'edited', committedSource: 'source' });
  expect(session.hasUnsavedChanges).toBe(true);
});


test('keeps a dirty session open without an injected discard policy', () => {
  const nativeConfirm = vi.spyOn(window, 'confirm');
  const session = new ShaderEditorSession({});
  session.open(target, 'source');
  session.changeDraft('draft');
  expect(session.requestClose()).toBe(false);
  expect(session.getSnapshot().draft).toBe('draft');
  expect(nativeConfirm).not.toHaveBeenCalled();
});
