// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test, vi } from 'vitest';

import {
  ANIMATION_FRAME_RATE_STORAGE_KEY,
  DEFAULT_ANIMATION_FRAME_RATE_SETTING,
  DEFAULT_RENDER_RESOLUTION_SETTING,
  RENDER_RESOLUTION_STORAGE_KEY,
  loadRenderResolutionSetting,
  renderResolutionScale,
  saveRenderResolutionSetting,
  animationFrameRateSettingToFrameRate,
  loadAnimationFrameRateSetting,
  saveAnimationFrameRateSetting,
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
  test('falls back to 30 when there is no saved value', () => {
    expect(loadAnimationFrameRateSetting(createStorage())).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
  });

  test.each(['off', '15', '30', '60', 'display'] as const)('reads %s', (value) => {
    const storage = createStorage(value);
    expect(loadAnimationFrameRateSetting(storage)).toBe(value);
    expect(storage.getItem).toHaveBeenCalledWith(ANIMATION_FRAME_RATE_STORAGE_KEY);
  });

  test.each([null, '', '0', '120', 'Infinity', '{}'])('falls back to 30 for invalid value %s', (value) => {
    expect(loadAnimationFrameRateSetting(createStorage(value))).toBe(DEFAULT_ANIMATION_FRAME_RATE_SETTING);
  });

  test('falls back to 30 when storage is unavailable or getItem fails', () => {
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
  test('defaults to auto and preserves CSS-pixel resolution at any DPR', () => {
    expect(loadRenderResolutionSetting(createStorage())).toBe(DEFAULT_RENDER_RESOLUTION_SETTING);
    expect(renderResolutionScale('auto', 1)).toBe(1);
    expect(renderResolutionScale('auto', 2)).toBe(1);
    expect(renderResolutionScale('auto', 0.8)).toBe(1);
  });

  test.each(['50', '60', '70', '80', '90', '100'] as const)('stores the %s%% physical-resolution preset', (value) => {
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
