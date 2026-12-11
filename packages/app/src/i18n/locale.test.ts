// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import type { AppSettingsStorage } from '../settings/app-settings';
import { LOCALE_STORAGE_KEY, applyDocumentLang, browserLanguages, isAppLocale, loadLocale, resolveLocale, saveLocale } from './locale';

function memoryStorage(initial: Record<string, string> = {}): AppSettingsStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => (key in values ? values[key] : null),
    setItem: (key, value) => { values[key] = value; },
  };
}

const brokenStorage: AppSettingsStorage = {
  getItem() { throw new Error('storage unavailable'); },
  setItem() { throw new Error('storage unavailable'); },
};

test('keeps an explicit choice regardless of the browser', () => {
  expect(resolveLocale('en', ['zh-CN'])).toBe('en');
  expect(resolveLocale('zh-CN', ['en-US'])).toBe('zh-CN');
  // A stored value this build does not speak is treated as no choice at all.
  expect(resolveLocale('fr', ['en-GB'])).toBe('en');
});

test('the first usable browser language decides', () => {
  expect(resolveLocale(null, ['en-US'])).toBe('en');
  expect(resolveLocale(null, ['zh-CN'])).toBe('zh-CN');
  // Traditional Chinese readers get the simplified interface; it is a known limit.
  expect(resolveLocale(null, ['zh-Hant-TW'])).toBe('zh-CN');
  expect(resolveLocale(null, ['zh_CN'])).toBe('zh-CN');
  // Unusable entries are skipped, but a usable one decides even if a later one is Chinese.
  expect(resolveLocale(null, ['', '  ', 'de-DE', 'zh-CN'])).toBe('en');
});

test('falls back to English when nothing usable is offered', () => {
  // A Chinese reader never lands here: their browser's first language is `zh*`.
  // Whoever does land here is better served by English than by Chinese.
  expect(resolveLocale(null, [])).toBe('en');
  expect(resolveLocale(null, ['', '   '])).toBe('en');
  expect(resolveLocale('fr', [])).toBe('en');
  expect(loadLocale(null, [])).toBe('en');
});

test('reads the stored preference before asking the browser', () => {
  expect(loadLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: 'en' }), ['zh-CN'])).toBe('en');
  expect(loadLocale(memoryStorage(), ['en-US'])).toBe('en');
  expect(loadLocale(null, ['zh-CN'])).toBe('zh-CN');
  // A preference store that refuses to answer must not break the interface language.
  expect(loadLocale(brokenStorage, ['en-US'])).toBe('en');
});

test('writes the preference under the App preference prefix, and swallows a refused write', () => {
  const storage = memoryStorage();
  saveLocale('en', storage);
  expect(storage.values).toEqual({ [LOCALE_STORAGE_KEY]: 'en' });
  saveLocale('zh-CN', storage);
  expect(storage.values[LOCALE_STORAGE_KEY]).toBe('zh-CN');
  expect(() => saveLocale('en', brokenStorage)).not.toThrow();
  expect(() => saveLocale('en', null)).not.toThrow();
});

test('only the two shipped languages are choices', () => {
  expect(isAppLocale('zh-CN')).toBe(true);
  expect(isAppLocale('en')).toBe(true);
  expect(isAppLocale('zh-Hant')).toBe(false);
  expect(isAppLocale(null)).toBe(false);
});

test('writes lang on the document element, so font fallback and screen readers agree', () => {
  const documentTarget = document.implementation.createHTMLDocument('locale');
  applyDocumentLang('en', documentTarget);
  expect(documentTarget.documentElement.lang).toBe('en');
  applyDocumentLang('zh-CN', documentTarget);
  expect(documentTarget.documentElement.lang).toBe('zh-CN');
});

test('browser preferences come in their own order, and a browser without any offers nothing', () => {
  const languages = browserLanguages();
  for (const language of languages) expect(typeof language).toBe('string');
  expect(browserLanguages(null)).toEqual([]);
  // Browsers that only report a single language still have to be understood.
  expect(browserLanguages({ languages: [], language: 'en-GB' } as unknown as Navigator)).toEqual(['en-GB']);
  expect(browserLanguages({ languages: ['en-GB', 'zh-CN'], language: 'en-GB' } as unknown as Navigator)).toEqual(['en-GB', 'zh-CN']);
});
