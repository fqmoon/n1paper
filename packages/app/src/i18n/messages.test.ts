// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { settingLabel } from '../settings/setting-labels';
import { currentLocale, initLocale, messagesFor, t, tList } from './i18n';
import { messages } from './messages';
import { english } from './messages.en';

test('every message has a translation and the translation adds none', () => {
  // The types already refuse a missing or an extra key; this is the runtime
  // counterpart, so a loosened type cannot pass unnoticed.
  expect(Object.keys(english).sort()).toEqual(Object.keys(messages).sort());
});

test('a key resolves through the same table in either language', () => {
  expect(messagesFor('zh-CN')).toBe(messages);
  expect(messagesFor('en')).toBe(english);
  expect(t('setting.fingerDrawing.label')).toBe(messages['setting.fingerDrawing.label']);
});

test('one setting name serves the settings panel and the shortcuts guide, in whatever language', () => {
  const zhName = settingLabel('fingerDrawing');
  expect(zhName).toBe(messages['setting.fingerDrawing.label']);
  expect(t('guide.settingMarker', zhName, true)).toBe(messages['guide.settingMarker'](zhName, true));
  expect(t('guide.settingMarker', zhName, true)).toContain(zhName);
  expect(t('setting.helpLabel', zhName)).toContain(zhName);

  try {
    // Resolving English is the same startup path with different inputs; there is
    // no state to set, which is the point.
    expect(initLocale(null, ['en-GB'])).toBe('en');
    expect(currentLocale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    const englishName = settingLabel('fingerDrawing');
    expect(englishName).toBe(english['setting.fingerDrawing.label']);
    expect(t('guide.settingMarker', englishName, false)).toBe(english['guide.settingMarker'](englishName, false));
    expect(t('guide.settingMarker', englishName, false)).toContain(englishName);
    expect(t('setting.helpLabel', englishName)).toContain(englishName);
    expect(t('settings.language.title')).toBe(english['settings.language.title']);
  } finally {
    initLocale(null, ['zh-CN']);
  }
  expect(currentLocale()).toBe('zh-CN');
  expect(document.documentElement.lang).toBe('zh-CN');
  expect(settingLabel('fingerDrawing')).toBe(zhName);
});

test('a list of sentences is read with tList, in whatever language', () => {
  expect(tList('boot.failure.noAdapter.steps')).toEqual(messages['boot.failure.noAdapter.steps']);

  try {
    initLocale(null, ['en-US']);
    const steps = tList('boot.failure.noAdapter.steps');
    expect(steps).toEqual(english['boot.failure.noAdapter.steps']);
    expect(steps.length).toBeGreaterThan(0);
    // A list key is not a sentence: the types keep the two apart, and the runtime
    // counterpart is that every item is a finished sentence.
    for (const step of steps) expect(step.endsWith('.')).toBe(true);
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
