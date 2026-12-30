// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test, vi } from 'vitest';

import {
  ANIMATION_FRAME_RATE_STORAGE_KEY,
  AUTO_MIN_RENDER_QUALITY,
  autoRenderQuality,
  DEFAULT_ANIMATION_FRAME_RATE_SETTING,
  DEFAULT_RENDER_RESOLUTION_SETTING,
  RENDER_RESOLUTION_STORAGE_KEY,
  loadRenderResolutionSetting,
  renderResolutionScale,
  saveRenderResolutionSetting,
  animationFrameRateSettingToFrameRate,
  loadAnimationFrameRateSetting,
  saveAnimationFrameRateSetting,
  POSITION_SMOOTHING_STORAGE_KEY,
  loadPositionSmoothingStrength,
  savePositionSmoothingStrength,
  DEFAULT_SHADER_EDITOR_OPACITY,
  SHADER_EDITOR_OPACITY_STORAGE_KEY,
  loadShaderEditorOpacity,
  saveShaderEditorOpacity,
  SPEED_SMOOTHING_STORAGE_KEY,
  loadSpeedSmoothingStrength,
  saveSpeedSmoothingStrength,
  DEFAULT_HOLD_TO_ERASE_ENABLED,
  HOLD_TO_ERASE_STORAGE_KEY,
  DEFAULT_FINGER_DRAWING_ENABLED,
  FINGER_DRAWING_STORAGE_KEY,
  loadFingerDrawingEnabled,
  loadHoldToEraseEnabled,
  saveFingerDrawingEnabled,
  saveHoldToEraseEnabled,
  type AppSettingsStorage,
} from './app-settings';

function createStorage(value: string | null = null): AppSettingsStorage {
  let storedValue = value;
  return {
    getItem: vi.fn(() => storedValue),
    setItem: vi.fn((_key, nextValue) => { storedValue = nextValue; }),
  };
}

describe('animation frame-rate app setting', () => {
  test('falls back to display when there is no saved value', () => {
    expect(loadAnimationFrameRateSetting(createStorage())).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
  });

  test.each(['off', '15', '30', '60', 'display'] as const)('reads %s', (value) => {
    const storage = createStorage(value);
    expect(loadAnimationFrameRateSetting(storage)).toBe(value);
    expect(storage.getItem).toHaveBeenCalledWith(ANIMATION_FRAME_RATE_STORAGE_KEY);
  });

  test.each([null, '', '0', '120', 'Infinity', '{}'])('falls back to display for invalid value %s', (value) => {
    expect(loadAnimationFrameRateSetting(createStorage(value))).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
  });

  test('falls back to display when storage is unavailable or getItem fails', () => {
    expect(loadAnimationFrameRateSetting(null)).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
    expect(loadAnimationFrameRateSetting({
      getItem: () => { throw new Error('storage unavailable'); },
      setItem: () => {},
    })).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
  });

  test.each([
    ['off', 0],
    ['15', 15],
    ['30', 30],
    ['60', 60],
    ['display', Infinity],
  ] as const)('maps %s to the SDK frame rate %s', (setting, frameRate) => {
    expect(animationFrameRateSettingToFrameRate(setting)).toBe(frameRate);
  });

  test('writes the persisted enum value', () => {
    const storage = createStorage();

    saveAnimationFrameRateSetting('60', storage);

    expect(storage.setItem).toHaveBeenCalledWith(ANIMATION_FRAME_RATE_STORAGE_KEY, '60');
    expect(loadAnimationFrameRateSetting(storage)).toBe('60');
  });

  test('swallows setItem failures', () => {
    const storage: AppSettingsStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded'); },
    };

    expect(() => saveAnimationFrameRateSetting('display', storage)).not.toThrow();
  });
});

describe('render resolution app setting', () => {
  test('defaults to auto and keeps the CSS-pixel grid above the quality floor', () => {
    expect(loadRenderResolutionSetting(createStorage())).toBe(DEFAULT_RENDER_RESOLUTION_SETTING);
    expect(renderResolutionScale('auto', 1)).toBe(1);
    expect(renderResolutionScale('auto', 1.25)).toBe(1);
    // A browser zoom below 1 also lands on the CSS grid, above the floor.
    expect(renderResolutionScale('auto', 0.8)).toBe(1);
  });

  test('raises the automatic scale to the quality floor once the CSS grid drops below it', () => {
    expect(AUTO_MIN_RENDER_QUALITY).toBe(0.7);
    // Below 1 / 0.7 the CSS grid is still the better of the two.
    expect(autoRenderQuality(1.4)).toBeCloseTo(1 / 1.4, 10);
    expect(renderResolutionScale('auto', 1.4)).toBe(1);
    // At and above it the floor takes over, so the scale tracks the DPR.
    expect(autoRenderQuality(1 / AUTO_MIN_RENDER_QUALITY)).toBeCloseTo(AUTO_MIN_RENDER_QUALITY, 10);
    expect(autoRenderQuality(1.5)).toBeCloseTo(AUTO_MIN_RENDER_QUALITY, 10);
    expect(renderResolutionScale('auto', 1.5)).toBeCloseTo(1.05, 10);
    expect(renderResolutionScale('auto', 2)).toBeCloseTo(1.4, 10);
    expect(renderResolutionScale('auto', 3)).toBeCloseTo(2.1, 10);
    // Invalid DPR falls back to 1, where the CSS grid is already above the floor.
    expect(renderResolutionScale('auto', Number.NaN)).toBe(1);
  });

  test.each(['10', '20', '30', '40', '50', '60', '70', '80', '90', '100'] as const)('stores the %s%% physical-resolution preset', (value) => {
    const storage = createStorage();
    saveRenderResolutionSetting(value, storage);
    expect(storage.setItem).toHaveBeenCalledWith(RENDER_RESOLUTION_STORAGE_KEY, value);
    expect(loadRenderResolutionSetting(storage)).toBe(value);
    expect(renderResolutionScale(value, 2)).toBe(2 * Number(value) / 100);
  });

  test.each([null, '', '25', '110', '0', '1'])('falls back to auto for invalid value %s', (value) => {
    expect(loadRenderResolutionSetting(createStorage(value))).toBe('auto');
  });

  test('tolerates unavailable storage', () => {
    expect(loadRenderResolutionSetting(null)).toBe('auto');
    expect(loadRenderResolutionSetting({ getItem: () => { throw new Error('denied'); }, setItem: () => {} })).toBe('auto');
    expect(() => saveRenderResolutionSetting('70', { getItem: () => null, setItem: () => { throw new Error('denied'); } })).not.toThrow();
  });
});

describe('input speed-smoothing strength setting', () => {
  test.each(Array.from({ length: 11 }, (_, i) => i * 10))('persists strength %s', (value) => {
    const storage = createStorage();
    saveSpeedSmoothingStrength(value, storage);
    expect(storage.setItem).toHaveBeenCalledWith(SPEED_SMOOTHING_STORAGE_KEY, String(value));
    expect(loadSpeedSmoothingStrength(storage)).toBe(value);
  });

  test.each([null, '', '-10', '110', '15', '20.5', 'NaN', 'Infinity', ' 20', '0x14'])('defaults to strength 20 for invalid %s', (value) => {
    expect(loadSpeedSmoothingStrength(createStorage(value))).toBe(20);
  });

  test.each([-10, 110, 15, 20.5, NaN, Infinity])('does not persist invalid %s', (value) => {
    const storage = createStorage();
    saveSpeedSmoothingStrength(value, storage);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('tolerates unavailable storage', () => {
    expect(loadSpeedSmoothingStrength(null)).toBe(20);
    const storage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadSpeedSmoothingStrength(storage)).toBe(20);
    expect(() => saveSpeedSmoothingStrength(30, storage)).not.toThrow();
  });
});

describe('input position-smoothing strength setting', () => {
  test.each(Array.from({ length: 11 }, (_, i) => i * 10))('persists strength %s', (value) => {
    const storage = createStorage();
    savePositionSmoothingStrength(value, storage);
    expect(storage.setItem).toHaveBeenCalledWith(POSITION_SMOOTHING_STORAGE_KEY, String(value));
    expect(loadPositionSmoothingStrength(storage)).toBe(value);
  });

  test.each([null, '', '-10', '110', '15', '20.5', 'NaN', 'Infinity', ' 20', '0x14'])('defaults to strength 20 for invalid %s', (value) => {
    expect(loadPositionSmoothingStrength(createStorage(value))).toBe(20);
  });

  test.each([-10, 110, 15, 20.5, NaN, Infinity])('does not persist invalid %s', (value) => {
    const storage = createStorage();
    savePositionSmoothingStrength(value, storage);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('tolerates unavailable storage', () => {
    expect(loadPositionSmoothingStrength(null)).toBe(20);
    const storage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadPositionSmoothingStrength(storage)).toBe(20);
    expect(() => savePositionSmoothingStrength(30, storage)).not.toThrow();
  });
});

describe('shader editor opacity app setting', () => {
  test('falls back to 90 when there is no saved value', () => {
    expect(loadShaderEditorOpacity(createStorage())).toBe(DEFAULT_SHADER_EDITOR_OPACITY);
  });

  test.each([50, 73, 90, 100])('reads %s', (value) => {
    const storage = createStorage(String(value));
    expect(loadShaderEditorOpacity(storage)).toBe(value);
    expect(storage.getItem).toHaveBeenCalledWith(SHADER_EDITOR_OPACITY_STORAGE_KEY);
  });

  test.each([null, '', '49', '101', '90.5', '090', 'auto'])('falls back to 90 for invalid value %s', (value) => {
    expect(loadShaderEditorOpacity(createStorage(value))).toBe(DEFAULT_SHADER_EDITOR_OPACITY);
  });

  test('writes an in-range integer and ignores anything else', () => {
    const storage = createStorage();
    saveShaderEditorOpacity(64, storage);
    expect(storage.setItem).toHaveBeenCalledWith(SHADER_EDITOR_OPACITY_STORAGE_KEY, '64');
    expect(loadShaderEditorOpacity(storage)).toBe(64);

    saveShaderEditorOpacity(49, storage);
    saveShaderEditorOpacity(90.5, storage);
    expect(loadShaderEditorOpacity(storage)).toBe(64);
  });

  test('tolerates unavailable storage', () => {
    expect(loadShaderEditorOpacity(null)).toBe(DEFAULT_SHADER_EDITOR_OPACITY);
    const storage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadShaderEditorOpacity(storage)).toBe(DEFAULT_SHADER_EDITOR_OPACITY);
    expect(() => saveShaderEditorOpacity(80, storage)).not.toThrow();
  });
});

describe('hold-to-erase app setting', () => {
  test('ships enabled when nothing was saved', () => {
    expect(loadHoldToEraseEnabled(createStorage())).toBe(true);
    expect(loadHoldToEraseEnabled(null)).toBe(true);
  });

  test.each([[ 'true', true ], [ 'false', false ]] as const)('reads %s', (value, expected) => {
    const storage = createStorage(value);
    expect(loadHoldToEraseEnabled(storage)).toBe(expected);
    expect(storage.getItem).toHaveBeenCalledWith(HOLD_TO_ERASE_STORAGE_KEY);
  });

  test.each([null, '', '1', '0', 'yes', 'TRUE'])('falls back to enabled for invalid value %s', (value) => {
    expect(loadHoldToEraseEnabled(createStorage(value))).toBe(DEFAULT_HOLD_TO_ERASE_ENABLED);
  });

  test('falls back to enabled when storage is unavailable or getItem fails', () => {
    expect(loadHoldToEraseEnabled({
      getItem: () => { throw new Error('storage unavailable'); },
      setItem: () => {},
    })).toBe(DEFAULT_HOLD_TO_ERASE_ENABLED);
  });

  test('round-trips the saved value', () => {
    const storage = createStorage();
    saveHoldToEraseEnabled(false, storage);
    expect(storage.setItem).toHaveBeenLastCalledWith(HOLD_TO_ERASE_STORAGE_KEY, 'false');
    expect(loadHoldToEraseEnabled(storage)).toBe(false);
    saveHoldToEraseEnabled(true, storage);
    expect(loadHoldToEraseEnabled(storage)).toBe(true);
  });

  test('ignores a non-boolean write and an unavailable storage', () => {
    const storage = createStorage('true');
    saveHoldToEraseEnabled('false' as unknown as boolean, storage);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(() => saveHoldToEraseEnabled(true, null)).not.toThrow();
  });
});

describe('finger drawing app setting', () => {
  test('ships enabled when nothing was saved', () => {
    expect(loadFingerDrawingEnabled(createStorage())).toBe(true);
    expect(loadFingerDrawingEnabled(null)).toBe(true);
  });

  test.each([[ 'true', true ], [ 'false', false ]] as const)('reads %s', (value, expected) => {
    const storage = createStorage(value);
    expect(loadFingerDrawingEnabled(storage)).toBe(expected);
    expect(storage.getItem).toHaveBeenCalledWith(FINGER_DRAWING_STORAGE_KEY);
  });

  test.each([null, '', '1', '0', 'yes', 'TRUE'])('falls back to enabled for invalid value %s', (value) => {
    expect(loadFingerDrawingEnabled(createStorage(value))).toBe(DEFAULT_FINGER_DRAWING_ENABLED);
  });

  test('falls back to enabled when storage is unavailable or getItem fails', () => {
    expect(loadFingerDrawingEnabled({
      getItem: () => { throw new Error('storage unavailable'); },
      setItem: () => {},
    })).toBe(DEFAULT_FINGER_DRAWING_ENABLED);
  });

  test('round-trips the saved value', () => {
    const storage = createStorage();
    saveFingerDrawingEnabled(false, storage);
    expect(storage.setItem).toHaveBeenLastCalledWith(FINGER_DRAWING_STORAGE_KEY, 'false');
    expect(loadFingerDrawingEnabled(storage)).toBe(false);
    saveFingerDrawingEnabled(true, storage);
    expect(loadFingerDrawingEnabled(storage)).toBe(true);
  });

  test('ignores a non-boolean write and an unavailable storage', () => {
    const storage = createStorage('true');
    saveFingerDrawingEnabled('false' as unknown as boolean, storage);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(() => saveFingerDrawingEnabled(true, null)).not.toThrow();
  });
});
