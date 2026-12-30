// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_SPEED_SMOOTHING_STRENGTH, isSpeedSmoothingStrength } from '../input/speed-smoothing';
import { DEFAULT_POSITION_SMOOTHING_STRENGTH, isPositionSmoothingStrength } from '../input/position-smoothing';

export const SPEED_SMOOTHING_STORAGE_KEY = 'n1paper.app.speed-smoothing-strength';

export function loadSpeedSmoothingStrength(storage: AppSettingsStorage | null = getDefaultStorage()): number {
  if (!storage) return DEFAULT_SPEED_SMOOTHING_STRENGTH;
  try {
    const value = storage.getItem(SPEED_SMOOTHING_STORAGE_KEY);
    const strength = Number(value);
    return isSpeedSmoothingStrength(strength) && String(strength) === value ? strength : DEFAULT_SPEED_SMOOTHING_STRENGTH;
  } catch {
    return DEFAULT_SPEED_SMOOTHING_STRENGTH;
  }
}

export function saveSpeedSmoothingStrength(strength: number, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || !isSpeedSmoothingStrength(strength)) return;
  try {
    storage.setItem(SPEED_SMOOTHING_STORAGE_KEY, String(strength));
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

export const POSITION_SMOOTHING_STORAGE_KEY = 'n1paper.app.position-smoothing-strength';

export function loadPositionSmoothingStrength(storage: AppSettingsStorage | null = getDefaultStorage()): number {
  if (!storage) return DEFAULT_POSITION_SMOOTHING_STRENGTH;
  try {
    const value = storage.getItem(POSITION_SMOOTHING_STORAGE_KEY);
    const strength = Number(value);
    return isPositionSmoothingStrength(strength) && String(strength) === value ? strength : DEFAULT_POSITION_SMOOTHING_STRENGTH;
  } catch {
    return DEFAULT_POSITION_SMOOTHING_STRENGTH;
  }
}

export function savePositionSmoothingStrength(strength: number, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || !isPositionSmoothingStrength(strength)) return;
  try {
    storage.setItem(POSITION_SMOOTHING_STORAGE_KEY, String(strength));
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

export const HOLD_TO_ERASE_STORAGE_KEY = 'n1paper.app.hold-to-erase';
/** Holding the pen still converts the current stroke; the App ships with it available. */
export const DEFAULT_HOLD_TO_ERASE_ENABLED = true;

export function loadHoldToEraseEnabled(storage: AppSettingsStorage | null = getDefaultStorage()): boolean {
  if (!storage) return DEFAULT_HOLD_TO_ERASE_ENABLED;
  try {
    const value = storage.getItem(HOLD_TO_ERASE_STORAGE_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return DEFAULT_HOLD_TO_ERASE_ENABLED;
  } catch {
    return DEFAULT_HOLD_TO_ERASE_ENABLED;
  }
}

export function saveHoldToEraseEnabled(enabled: boolean, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || typeof enabled !== 'boolean') return;
  try {
    storage.setItem(HOLD_TO_ERASE_STORAGE_KEY, String(enabled));
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

export const FINGER_DRAWING_STORAGE_KEY = 'n1paper.app.finger-drawing';
/** A finger draws like any other pointer until the user turns that off. */
export const DEFAULT_FINGER_DRAWING_ENABLED = true;

export function loadFingerDrawingEnabled(storage: AppSettingsStorage | null = getDefaultStorage()): boolean {
  if (!storage) return DEFAULT_FINGER_DRAWING_ENABLED;
  try {
    const value = storage.getItem(FINGER_DRAWING_STORAGE_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return DEFAULT_FINGER_DRAWING_ENABLED;
  } catch {
    return DEFAULT_FINGER_DRAWING_ENABLED;
  }
}

export function saveFingerDrawingEnabled(enabled: boolean, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || typeof enabled !== 'boolean') return;
  try {
    storage.setItem(FINGER_DRAWING_STORAGE_KEY, String(enabled));
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

export type AnimationFrameRateSetting = 'off' | '15' | '30' | '60' | 'display';
export type RenderResolutionSetting = 'auto' | '10' | '20' | '30' | '40' | '50' | '60' | '70' | '80' | '90' | '100';

export interface AppSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const ANIMATION_FRAME_RATE_STORAGE_KEY = 'n1paper.app.animation-frame-rate';
export const DEFAULT_ANIMATION_FRAME_RATE_SETTING: AnimationFrameRateSetting = 'display';
export const RENDER_RESOLUTION_STORAGE_KEY = 'n1paper.app.render-resolution';
export const DEFAULT_RENDER_RESOLUTION_SETTING: RenderResolutionSetting = 'auto';

const RENDER_RESOLUTION_SETTINGS: readonly RenderResolutionSetting[] = ['auto', '10', '20', '30', '40', '50', '60', '70', '80', '90', '100'];

export function isRenderResolutionSetting(value: unknown): value is RenderResolutionSetting {
  return typeof value === 'string' && RENDER_RESOLUTION_SETTINGS.includes(value as RenderResolutionSetting);
}

/**
 * 自动档的质量系数下限：渲染像素不低于屏幕物理像素的这个比例。
 * 自动档的基准是「1 渲染像素 = 1 CSS 像素」，即 1 / DPR；该基准低于本值时才抬起来。
 * 见 docs/adr/0024-auto-render-resolution-floor.md。
 */
export const AUTO_MIN_RENDER_QUALITY = 0.7;

/** 自动档的质量系数，即渲染像素占屏幕物理像素的比例；滑杆读数与倍率都从它派生。 */
export function autoRenderQuality(dpr: number): number {
  const pixelRatio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.max(1 / pixelRatio, AUTO_MIN_RENDER_QUALITY);
}

/** 返回相对于 canvas CSS 尺寸的倍率；手动百分比直接是质量系数，自动档取其系数再乘 DPR。 */
export function renderResolutionScale(setting: RenderResolutionSetting, dpr: number): number {
  const pixelRatio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return setting === 'auto' ? pixelRatio * autoRenderQuality(pixelRatio) : pixelRatio * Number(setting) / 100;
}

export function loadRenderResolutionSetting(storage: AppSettingsStorage | null = getDefaultStorage()): RenderResolutionSetting {
  if (!storage) return DEFAULT_RENDER_RESOLUTION_SETTING;
  try {
    const value = storage.getItem(RENDER_RESOLUTION_STORAGE_KEY);
    return isRenderResolutionSetting(value) ? value : DEFAULT_RENDER_RESOLUTION_SETTING;
  } catch {
    return DEFAULT_RENDER_RESOLUTION_SETTING;
  }
}

export function saveRenderResolutionSetting(
  setting: RenderResolutionSetting,
  storage: AppSettingsStorage | null = getDefaultStorage(),
): void {
  if (!storage || !isRenderResolutionSetting(setting)) return;
  try {
    storage.setItem(RENDER_RESOLUTION_STORAGE_KEY, setting);
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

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

export const SHADER_EDITOR_OPACITY_STORAGE_KEY = 'n1paper.app.shader-editor-opacity';
export const DEFAULT_SHADER_EDITOR_OPACITY = 90;
export const MIN_SHADER_EDITOR_OPACITY = 50;
export const MAX_SHADER_EDITOR_OPACITY = 100;

export function isShaderEditorOpacity(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= MIN_SHADER_EDITOR_OPACITY && value <= MAX_SHADER_EDITOR_OPACITY;
}

export function loadShaderEditorOpacity(storage: AppSettingsStorage | null = getDefaultStorage()): number {
  if (!storage) return DEFAULT_SHADER_EDITOR_OPACITY;
  try {
    const value = storage.getItem(SHADER_EDITOR_OPACITY_STORAGE_KEY);
    const opacity = Number(value);
    return isShaderEditorOpacity(opacity) && String(opacity) === value ? opacity : DEFAULT_SHADER_EDITOR_OPACITY;
  } catch {
    return DEFAULT_SHADER_EDITOR_OPACITY;
  }
}

export function saveShaderEditorOpacity(opacity: number, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || !isShaderEditorOpacity(opacity)) return;
  try {
    storage.setItem(SHADER_EDITOR_OPACITY_STORAGE_KEY, String(opacity));
  } catch {
    // A preference storage failure must not break App interaction.
  }
}

/** The browser preference backend; also the default for feature-owned preferences. */
export function getDefaultStorage(): AppSettingsStorage | null {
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
