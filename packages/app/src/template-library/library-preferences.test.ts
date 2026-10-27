// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import type { AppSettingsStorage } from '../settings/app-settings';
import {
  COLLAPSED_GROUPS_STORAGE_KEY,
  PREVIEW_TIER_STORAGE_KEY,
  SCROLL_ANCHOR_STORAGE_KEY,
  loadCollapsedGroups,
  loadPreviewTier,
  loadScrollAnchor,
  saveCollapsedGroups,
  savePreviewTier,
  saveScrollAnchor,
} from './library-preferences';
import { DEFAULT_PREVIEW_TIER, type PreviewTier } from './preview-tiers';
import type { TemplateLibraryGroup } from './library-preferences';

function memoryStorage(initial: Record<string, string> = {}): AppSettingsStorage & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  };
}

const failingStorage: AppSettingsStorage = {
  getItem: () => { throw new Error('storage unavailable'); },
  setItem: () => { throw new Error('storage unavailable'); },
};

test('每个偏好都有独立的默认值', () => {
  const storage = memoryStorage();

  expect(loadCollapsedGroups(storage)).toEqual(['experimental']);
  expect(loadScrollAnchor(storage)).toBeNull();
  expect(loadPreviewTier(storage)).toBe(DEFAULT_PREVIEW_TIER);
  expect(storage.values.size).toBe(0);
});

test('三项偏好各自往返，互不影响', () => {
  const storage = memoryStorage();

  saveCollapsedGroups(['user'], storage);
  savePreviewTier('large', storage);
  saveScrollAnchor({ kind: 'card', uuid: 'user-1', group: 'user', offset: 12.5 }, storage);

  expect(loadCollapsedGroups(storage)).toEqual(['user']);
  expect(loadPreviewTier(storage)).toBe('large');
  expect(loadScrollAnchor(storage)).toEqual({ kind: 'card', uuid: 'user-1', group: 'user', offset: 12.5 });
  expect(loadCollapsedGroups(storage)).not.toContain('experimental');
});

test('一项损坏只回退该项的默认值', () => {
  const storage = memoryStorage({
    [COLLAPSED_GROUPS_STORAGE_KEY]: '{"not":"a list"',
    [SCROLL_ANCHOR_STORAGE_KEY]: JSON.stringify({ kind: 'group', group: 'unknown-group', offset: 3 }),
    [PREVIEW_TIER_STORAGE_KEY]: 'huge',
  });

  expect(loadCollapsedGroups(storage)).toEqual(['experimental']);
  expect(loadScrollAnchor(storage)).toBeNull();
  expect(loadPreviewTier(storage)).toBe(DEFAULT_PREVIEW_TIER);

  storage.setItem(PREVIEW_TIER_STORAGE_KEY, 'small');
  storage.setItem(SCROLL_ANCHOR_STORAGE_KEY, JSON.stringify({ kind: 'group', group: 'system', offset: -20 }));
  expect(loadPreviewTier(storage)).toBe('small');
  expect(loadCollapsedGroups(storage)).toEqual(['experimental']);
});

test('结构不合法的折叠集合整体回退，而不是部分采纳', () => {
  expect(loadCollapsedGroups(memoryStorage({ [COLLAPSED_GROUPS_STORAGE_KEY]: JSON.stringify(['user', 'nope']) })))
    .toEqual(['experimental']);
  expect(loadCollapsedGroups(memoryStorage({ [COLLAPSED_GROUPS_STORAGE_KEY]: JSON.stringify(['user', 'user']) })))
    .toEqual(['user']);
});

test('只有完整锚点才有意义，缺失标识或偏移都视为无锚点', () => {
  expect(loadScrollAnchor(memoryStorage({ [SCROLL_ANCHOR_STORAGE_KEY]: JSON.stringify({ kind: 'card', uuid: '', group: 'user', offset: 0 }) })))
    .toBeNull();
  expect(loadScrollAnchor(memoryStorage({ [SCROLL_ANCHOR_STORAGE_KEY]: JSON.stringify({ kind: 'card', uuid: 'user-1', group: 'user' }) })))
    .toBeNull();
  expect(loadScrollAnchor(memoryStorage({ [SCROLL_ANCHOR_STORAGE_KEY]: JSON.stringify({ kind: 'card', uuid: 'user-1', offset: 4 }) })))
    .toBeNull();
});

test('非法值不写入，存储失败静默返回默认', () => {
  const storage = memoryStorage();
  saveCollapsedGroups(['nope'] as unknown as TemplateLibraryGroup[], storage);
  savePreviewTier('huge' as unknown as PreviewTier, storage);
  saveScrollAnchor({ kind: 'group', group: 'user', offset: Number.NaN }, storage);
  expect(storage.values.size).toBe(0);

  expect(() => savePreviewTier('small', failingStorage)).not.toThrow();
  expect(() => saveCollapsedGroups(['user'], failingStorage)).not.toThrow();
  expect(() => saveScrollAnchor({ kind: 'group', group: 'user', offset: 1 }, failingStorage)).not.toThrow();
  // A read failure never breaks rendering; the defaults simply apply.
  expect(loadPreviewTier(failingStorage)).toBe(DEFAULT_PREVIEW_TIER);
  expect(loadCollapsedGroups(failingStorage)).toEqual(['experimental']);
  expect(loadScrollAnchor(failingStorage)).toBeNull();
});
