// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Messages } from './messages';

/**
 * The translation, shaped by the source table rather than by a second
 * declaration of the same keys. English follows `docs/terminology/app.md` for
 * the names it already fixes (Finger Drawing, Hold to Erase) instead of
 * inventing a second vocabulary in the interface.
 *
 * A message whose parameters only one language uses still takes them: the pair
 * has to accept the same arguments, so the call site does not learn which
 * language it is speaking to.
 */
export const english: Messages = {
  'settings.interface.title': 'Interface',
  'settings.language.title': 'Language',
  'settings.language.failed': 'Could not switch language: your work was not saved. Try again once it saves.',
  'setting.fingerDrawing.label': 'Finger Drawing',
  'setting.holdToErase.label': 'Hold to Erase',
  'setting.helpLabel': (name) => `${name} help`,
  'guide.settingMarker': (name, on) => `Requires ${name} ${on ? 'on' : 'off'}`,
};
