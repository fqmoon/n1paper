// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { getDefaultStorage, type AppSettingsStorage } from '../settings/app-settings';

/**
 * The languages this build speaks. Traditional Chinese is not one of them: a
 * `zh-Hant` reader sees the simplified interface, which is a known limit rather
 * than an oversight.
 */
export type AppLocale = 'zh-CN' | 'en';

export const LOCALE_STORAGE_KEY = 'n1paper.app.locale';

/**
 * What a reader gets when the page cannot tell who they are: no usable browser
 * language, or a stored value this build does not speak. English, because the
 * readers who land here are far more likely to read English than Chinese, and
 * a Chinese reader never lands here — their browser's first language is `zh*`.
 *
 * The static launch page carries the same answer as its hardcoded `<html lang>`
 * and as the default side of its CSS; all three have to move together.
 */
export const FALLBACK_LOCALE: AppLocale = 'en';

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'zh-CN' || value === 'en';
}

/**
 * Explicit choice, then the browser's own preference, then the fallback.
 *
 * Only the first usable browser language decides: `navigator.languages` is a
 * preference order, so a reader whose first pick is a language this build does
 * not speak is better served by the fallback than by their third.
 *
 * The static launch page carries a second copy of this rule, because it has to
 * be right before any module is evaluated and an inline script cannot import
 * one. Both copies name each other; see the script in `index.html`.
 */
export function resolveLocale(stored: string | null, languages: readonly string[] = []): AppLocale {
  if (isAppLocale(stored)) return stored;
  for (const language of languages) {
    if (typeof language !== 'string') continue;
    const tag = language.trim().toLowerCase();
    if (!tag) continue;
    if (tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_')) return 'zh-CN';
    return 'en';
  }
  return FALLBACK_LOCALE;
}

/** The browser's preferences in their own order, or nothing where there is no browser (`null`). */
export function browserLanguages(
  target: Navigator | null | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): readonly string[] {
  if (!target) return [];
  const languages = target.languages;
  if (languages && languages.length > 0) return languages;
  return target.language ? [target.language] : [];
}

export function loadLocale(
  storage: AppSettingsStorage | null = getDefaultStorage(),
  languages: readonly string[] = browserLanguages(),
): AppLocale {
  let stored: string | null = null;
  try {
    stored = storage?.getItem(LOCALE_STORAGE_KEY) ?? null;
  } catch {
    // A reader without preference storage falls back to the browser's language.
  }
  return resolveLocale(stored, languages);
}

export function saveLocale(locale: AppLocale, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || !isAppLocale(locale)) return;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The reload that follows then resolves from the browser instead; the reader
    // sees the language they did not pick rather than a broken page.
  }
}

/**
 * `lang` has to be right from the first frame: font fallback and screen readers
 * take their cue from it, and a wrong one is invisible to anyone who does not
 * depend on it.
 */
export function applyDocumentLang(locale: AppLocale, documentTarget: Document = document): void {
  documentTarget.documentElement.lang = locale;
}
