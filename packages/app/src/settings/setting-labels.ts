// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { t } from '../i18n/i18n';
import type { MessageKey } from '../i18n/messages';

/**
 * Names of the settings that change how the Canvas reads input. The shortcuts
 * guide quotes them, so the reader can take the same words to the settings
 * panel; both surfaces resolving the same message is what makes that promise
 * checkable instead of approximate.
 */
export const SETTING_LABEL_KEYS = {
  fingerDrawing: 'setting.fingerDrawing.label',
  holdToErase: 'setting.holdToErase.label',
} as const satisfies Record<string, MessageKey>;

export type SettingLabelKey = keyof typeof SETTING_LABEL_KEYS;

/** The setting's name in the reader's language, exactly as both surfaces show it. */
export function settingLabel(key: SettingLabelKey): string {
  return t(SETTING_LABEL_KEYS[key]);
}
