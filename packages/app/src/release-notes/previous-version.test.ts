// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

import type { AppSettingsStorage } from '../settings/app-settings';
import {
  markVersionSeen,
  readVersionNotesState,
  RELEASE_NOTES_VERSION_STORAGE_KEY,
} from './previous-version';

function createStorage(initial: string | null = null): AppSettingsStorage & { value: string | null } {
  const storage = {
    value: initial,
    getItem: vi.fn((key: string) => key === RELEASE_NOTES_VERSION_STORAGE_KEY ? storage.value : null),
    setItem: vi.fn((key: string, next: string) => { if (key === RELEASE_NOTES_VERSION_STORAGE_KEY) storage.value = next; }),
  };
  return storage;
}

test('announces without naming a version when nothing is stored', () => {
  expect(readVersionNotesState({ current: '0.51.0', storage: createStorage() }))
    .toEqual({ announce: true, previousVersion: null });
});

test('stays quiet when the stored version is the running one', () => {
  expect(readVersionNotesState({ current: '0.51.0', storage: createStorage('0.51.0') }))
    .toEqual({ announce: false, previousVersion: null });
});

test('announces and names the stored version when it differs', () => {
  expect(readVersionNotesState({ current: '0.51.0', storage: createStorage('0.50.1') }))
    .toEqual({ announce: true, previousVersion: '0.50.1' });
});

test('accepts the prerelease shape the manifest can carry', () => {
  expect(readVersionNotesState({ current: '0.51.0', storage: createStorage('0.50.0-rc.1') }))
    .toEqual({ announce: true, previousVersion: '0.50.0-rc.1' });
});

test.each([null, '', '0.51', 'v0.51.0', '51', '{}', '0.51.0 ', ' 0.51.0'])('announces without naming when %o is unusable', (stored) => {
  expect(readVersionNotesState({ current: '0.51.0', storage: createStorage(stored) }))
    .toEqual({ announce: true, previousVersion: null });
});

test('announces when storage cannot be read', () => {
  const storage: AppSettingsStorage = {
    getItem: vi.fn(() => { throw new Error('blocked'); }),
    setItem: vi.fn(),
  };
  expect(readVersionNotesState({ current: '0.51.0', storage })).toEqual({ announce: true, previousVersion: null });
  expect(readVersionNotesState({ current: '0.51.0', storage: null })).toEqual({ announce: true, previousVersion: null });
});

test('recording the shown version silences the next reading of the same build', () => {
  const storage = createStorage('0.50.1');
  markVersionSeen({ current: '0.51.0', storage });
  expect(storage.value).toBe('0.51.0');
  expect(readVersionNotesState({ current: '0.51.0', storage })).toEqual({ announce: false, previousVersion: null });
});

test('a failing write is swallowed and leaves the stored value alone', () => {
  const storage: AppSettingsStorage = {
    getItem: vi.fn(() => '0.50.1'),
    setItem: vi.fn(() => { throw new Error('quota'); }),
  };
  expect(() => markVersionSeen({ current: '0.51.0', storage })).not.toThrow();
  expect(readVersionNotesState({ current: '0.51.0', storage })).toEqual({ announce: true, previousVersion: '0.50.1' });
});
