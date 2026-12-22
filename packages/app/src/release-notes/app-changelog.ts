// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import CHANGELOG_EN_SOURCE from '../../CHANGELOG.en.md?raw';
import CHANGELOG_SOURCE from '../../CHANGELOG.md?raw';

import type { AppLocale } from '@/i18n/locale';

import { parseLatestRelease, type Release } from './changelog';

/**
 * Both copies travel inside the bundle, exactly as the version constants do:
 * the build that is running is the only build whose notes it can talk about,
 * and it must read the same offline.
 */
const shipped: Record<AppLocale, Release | null> = {
  'zh-CN': parseLatestRelease(CHANGELOG_SOURCE),
  en: parseLatestRelease(CHANGELOG_EN_SOURCE),
};

/**
 * The notes for this page's language. The language is a startup parameter, read
 * at render time rather than when this module loads: it is resolved just before
 * the first render, and a top-level decision would freeze the default.
 */
export function latestReleaseFor(locale: AppLocale): Release | null {
  return resolveRelease(locale, shipped);
}

/**
 * The full history, on GitHub, in the reader's language. This is a module
 * function rather than a constant for the same reason as `latestReleaseFor`:
 * the language is resolved after module evaluation.
 */
export function changelogUrlFor(locale: AppLocale): string {
  return `https://github.com/fqmoon/n1paper/blob/master/packages/app/${locale === 'en' ? 'CHANGELOG.en.md' : 'CHANGELOG.md'}`;
}

/**
 * The requested language's copy, else English, else nothing — the same fallback
 * the language rules use, so an unreadable copy still leaves complete notes
 * rather than an empty panel.
 */
export function resolveRelease(
  locale: AppLocale,
  copies: Partial<Record<AppLocale, Release | null>>,
): Release | null {
  return copies[locale] ?? copies.en ?? null;
}
