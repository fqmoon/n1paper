// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { ShaderEditorSession } from './shader-editor-session';

const target = { paperId: 'paper-1', layerId: 'layer-1' };

let confirmDiscard: ReturnType<typeof vi.fn>;

function createSession() {
  confirmDiscard = vi.fn(() => false);
  return new ShaderEditorSession({
    confirmDiscard,
    onApply: vi.fn(),
  });
}

afterEach(() => vi.restoreAllMocks());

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

test('declined reset preserves the dirty draft', () => {
  const session = createSession();
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(session.reset('default')).toBe(false);
  expect(session.getSnapshot().draft).toBe('edited');
});

test('apply updates the dirty baseline and reset confirms an overwrite', () => {
  const onApply = vi.fn();
  confirmDiscard = vi.fn(() => true);
  const session = new ShaderEditorSession({ confirmDiscard, onApply });
  session.open(target, 'source');
  session.changeDraft('edited');
  session.apply('edited');

  expect(session.hasUnsavedChanges).toBe(false);
  expect(onApply).toHaveBeenCalledWith('edited', target);
  expect(session.reset('default')).toBe(true);
  expect(session.hasUnsavedChanges).toBe(true);
});

test('does not update the baseline when applying externally fails', () => {
  const onApply = vi.fn(() => { throw new Error('apply failed'); });
  const session = new ShaderEditorSession({ confirmDiscard: vi.fn(() => true), onApply });
  session.open(target, 'source');
  session.changeDraft('edited');

  expect(() => session.apply('edited')).toThrow('apply failed');
  expect(session.getSnapshot()).toMatchObject({ draft: 'edited', committedSource: 'source' });
  expect(session.hasUnsavedChanges).toBe(true);
});
