// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type AnimationFrameRateSetting = 'off' | '15' | '30' | '60' | 'display';

export interface AppSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const ANIMATION_FRAME_RATE_STORAGE_KEY = 'n1paper.app.animation-frame-rate';
export const DEFAULT_ANIMATION_FRAME_RATE_SETTING: AnimationFrameRateSetting = '30';

const ANIMATION_FRAME_RATE_SETTINGS: readonly AnimationFrameRateSetting[] = ['off', '15', '30', '60', 'display'];

export function isAnimationFrameRateSetting(value: unknown): value is AnimationFrameRateSetting {
  return typeof value === 'string' && ANIMATION_FRAME_RATE_SETTINGS.includes(value as AnimationFrameRateSetting);
}

export function animationFrameRateSettingToFrameRate(setting: AnimationFrameRateSetting): number {
  switch (setting) {
    case 'off': return 0;
    case '15': return 15;
    case '30': return 30;
    case '60': return 60;
    case 'display': return Infinity;
  }
}

function getDefaultStorage(): AppSettingsStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadAnimationFrameRateSetting(storage: AppSettingsStorage | null = getDefaultStorage()): AnimationFrameRateSetting {
  if (!storage) return DEFAULT_ANIMATION_FRAME_RATE_SETTING;
  try {
    const value = storage.getItem(ANIMATION_FRAME_RATE_STORAGE_KEY);
    return isAnimationFrameRateSetting(value) ? value : DEFAULT_ANIMATION_FRAME_RATE_SETTING;
  } catch {
    return DEFAULT_ANIMATION_FRAME_RATE_SETTING;
  }
}

export function saveAnimationFrameRateSetting(
  setting: AnimationFrameRateSetting,
  storage: AppSettingsStorage | null = getDefaultStorage(),
): void {
  if (!storage || !isAnimationFrameRateSetting(setting)) return;
  try {
    storage.setItem(ANIMATION_FRAME_RATE_STORAGE_KEY, setting);
  } catch {
    // A preference storage failure must not break App interaction.
  }
}
