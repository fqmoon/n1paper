// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Names of the settings that change how the Canvas reads input. The shortcuts
 * guide quotes them, so the reader can take the same words to the settings
 * panel; keeping one copy is what makes that promise checkable instead of
 * approximate.
 */
export const SETTING_LABELS = {
  fingerDrawing: '手指书写',
  holdToErase: '停顿变橡皮擦',
} as const;

export type SettingLabelKey = keyof typeof SETTING_LABELS;
