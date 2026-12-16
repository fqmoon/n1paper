// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { getDefaultStorage, type AppSettingsStorage } from '../settings/app-settings';
import { applyDocumentLang, browserLanguages, loadLocale, type AppLocale } from './locale';
import { messages, type ListMessageKey, type MessageArgs, type MessageKey, type Messages, type TextMessageKey } from './messages';
import { english } from './messages.en';

/** The table for one language; the only place that pairs a locale with its words. */
export function messagesFor(locale: AppLocale): Messages {
  return locale === 'en' ? english : messages;
}

/**
 * The language of this page load. It is a startup parameter, not state: the only
 * way to change it is picking another one in settings, which reloads the page.
 * Living here rather than in a React value is what lets modules and non-React
 * surfaces ask the same question without a provider above them.
 */
let activeLocale: AppLocale = 'zh-CN';

/**
 * Resolve the language once, before the first render, and write `<html lang>`.
 * The entry point calls this; tests call it with explicit inputs instead of
 * reaching for the browser's.
 */
export function initLocale(
  storage: AppSettingsStorage | null = getDefaultStorage(),
  languages: readonly string[] = browserLanguages(),
): AppLocale {
  activeLocale = loadLocale(storage, languages);
  applyDocumentLang(activeLocale);
  return activeLocale;
}

export function currentLocale(): AppLocale {
  return activeLocale;
}

/**
 * Language tag handed to the SDK's Shader metadata selector for this page load.
 * The `zh-CN` interface is Simplified Chinese; every other interface language asks
 * for the untagged default text by passing an unmatched tag.
 */
export function shaderTextLanguageTag(): 'zh-Hans' | '' {
  return activeLocale === 'zh-CN' ? 'zh-Hans' : '';
}

/** The message for `key`, in the language this page load resolved. */
export function t<K extends TextMessageKey>(key: K, ...args: MessageArgs<K>): string {
  const value: unknown = messagesFor(activeLocale)[key];
  return typeof value === 'function'
    ? (value as (...received: MessageArgs<K>) => string)(...args)
    : String(value);
}

/**
 * The list for `key`. Lists are read apart from sentences so the type system can
 * keep them apart: handing a list key to `t`, or a sentence key to `tList`, does
 * not compile.
 */
export function tList<K extends ListMessageKey>(key: K): readonly string[] {
  const value: unknown = messagesFor(activeLocale)[key];
  return Array.isArray(value) ? (value as readonly string[]) : [];
}
