// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

import type { AppLocale } from './locale';
import { switchAppLocale, switchLocale } from './locale-switch';

test('ends the stroke, saves, writes the preference, and only then reloads', async () => {
  const order: string[] = [];
  await switchLocale('en', {
    endActiveStroke: () => { order.push('end stroke'); },
    flush: async () => {
      order.push('flush starts');
      await Promise.resolve();
      order.push('flush settles');
    },
    save: (locale: AppLocale) => { order.push(`save ${locale}`); },
    reload: () => { order.push('reload'); },
  });
  expect(order).toEqual(['end stroke', 'flush starts', 'flush settles', 'save en', 'reload']);
});

test('a save that fails leaves the preference untouched and never reloads', async () => {
  const saved: AppLocale[] = [];
  const reload = vi.fn();
  await expect(switchLocale('en', {
    endActiveStroke: () => {},
    flush: () => Promise.reject(new Error('storage full')),
    save: (locale) => { saved.push(locale); },
    reload,
  })).rejects.toThrow('storage full');
  expect(saved).toEqual([]);
  expect(reload).not.toHaveBeenCalled();
});

test('the App binding drains the session it was given, in order, and surfaces its failure', async () => {
  const order: string[] = [];
  const saved: AppLocale[] = [];
  const reload = vi.fn();

  await switchAppLocale('en', {
    session: { flush: async () => { order.push('flush'); } },
    endActiveStroke: () => { order.push('end stroke'); },
    save: (locale) => { order.push('save'); saved.push(locale); },
    reload: () => { order.push('reload'); },
  });
  expect(order).toEqual(['end stroke', 'flush', 'save', 'reload']);
  expect(saved).toEqual(['en']);

  // The failure the session reports is the one the dialog shows, unchanged.
  const failure = new Error('quota exceeded');
  const savedAfterFailure: AppLocale[] = [];
  await expect(switchAppLocale('en', {
    session: { flush: () => Promise.reject(failure) },
    endActiveStroke: () => {},
    save: (locale) => { savedAfterFailure.push(locale); },
    reload,
  })).rejects.toBe(failure);
  expect(savedAfterFailure).toEqual([]);
  expect(reload).not.toHaveBeenCalled();
});

test('without a session there is nothing to drain, so the switch still goes through', async () => {
  const saved: AppLocale[] = [];
  const reload = vi.fn();
  await switchAppLocale('en', {
    session: null,
    endActiveStroke: () => {},
    save: (locale) => { saved.push(locale); },
    reload,
  });
  expect(saved).toEqual(['en']);
  expect(reload).toHaveBeenCalledOnce();
});
