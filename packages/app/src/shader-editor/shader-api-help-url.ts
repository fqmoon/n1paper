// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import englishDocument from 'n1paper/shader-api.md?url&no-inline';
import chineseDocument from 'n1paper/shader-api.zh.md?url&no-inline';

import { currentLocale } from '@/i18n/i18n';

/**
 * The Shader API document written in the reader's language.
 *
 * Both files ship with the app, so picking one is a rendering-time question:
 * `initLocale()` runs before the first render and later than module evaluation,
 * which is why the choice cannot live in a module-level constant.
 */
export function shaderApiHelpUrl(): string {
  return currentLocale() === 'en' ? englishDocument : chineseDocument;
}
