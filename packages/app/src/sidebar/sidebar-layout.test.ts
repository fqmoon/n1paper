// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { allocateSidebars, setSidebarOpen, sidebarMode, type SidebarId, type SidebarLayout } from './sidebar-layout';

const space = { width: 1400, paper: 281, layer: 281, canvas: 620 };
const modes = (layout: SidebarLayout) => [sidebarMode(layout, 'paper'), sidebarMode(layout, 'layer')];
const resize = (layout: SidebarLayout, width: number) => allocateSidebars(layout.open, layout.docks, { ...layout.space, width });

test.each<SidebarId>(['paper', 'layer'])('keeps the first %s Dock when opening the other panel', (first) => {
  const second = first === 'paper' ? 'layer' : 'paper';
  let layout = allocateSidebars([], [], { ...space, width: 1000 });
  layout = setSidebarOpen(layout, first, true);
  layout = setSidebarOpen(layout, second, true);
  expect(sidebarMode(layout, first)).toBe('dock');
  expect(sidebarMode(layout, second)).toBe('overlay');
  expect(layout.docks).toEqual([first]);
  layout = resize(layout, 1400);
  expect(modes(layout)).toEqual(['dock', 'dock']);
  layout = resize(layout, 1000);
  expect(layout.docks).toEqual([first]);
});

test('resize hides only presentation, and restores both intents after all Docks are lost', () => {
  let layout = setSidebarOpen(allocateSidebars(['paper'], ['paper'], space), 'layer', true);
  layout = resize(layout, 1000);
  expect(modes(layout)).toEqual(['dock', 'overlay']);
  layout = resize(layout, 700);
  expect(modes(layout)).toEqual(['hidden', 'overlay']);
  expect(layout.open).toEqual(['paper', 'layer']);
  layout = resize(layout, 1400);
  expect(modes(layout)).toEqual(['dock', 'dock']);
});

test('explicit Overlay replacement and closing clear intent across future resizing', () => {
  let layout = allocateSidebars(['paper', 'layer'], [], { ...space, width: 700 });
  layout = setSidebarOpen(layout, 'paper', true);
  expect(modes(layout)).toEqual(['overlay', 'hidden']);
  expect(layout.open).toEqual(['paper']);
  layout = resize(layout, 1400);
  expect(modes(layout)).toEqual(['dock', 'hidden']);
  layout = setSidebarOpen(layout, 'paper', false);
  expect(resize(layout, 700).open).toEqual([]);
  expect(resize(layout, 1400).open).toEqual([]);
});

test('opening a panel that fits Dock preserves an existing Overlay and gives actual Dock admission priority', () => {
  let layout = allocateSidebars(['paper'], [], { width: 950, paper: 400, layer: 250, canvas: 620 });
  expect(modes(layout)).toEqual(['overlay', 'hidden']);
  layout = setSidebarOpen(layout, 'layer', true);
  expect(modes(layout)).toEqual(['overlay', 'dock']);
  layout = resize(layout, 1400);
  expect(layout.docks).toEqual(['layer', 'paper']);
  layout = resize(layout, 1100);
  expect(modes(layout)).toEqual(['overlay', 'dock']);
});

test('uses inclusive exact space boundaries and a stable result on repeated measurements', () => {
  let layout = allocateSidebars(['layer', 'paper'], [], { ...space, width: 1182 });
  expect(modes(layout)).toEqual(['dock', 'dock']);
  layout = resize(layout, 1181);
  expect(modes(layout)).toEqual(['overlay', 'dock']);
  expect(resize(layout, 1181)).toEqual(layout);
  layout = resize(layout, 901);
  expect(layout.docks).toEqual(['layer']);
  layout = resize(layout, 900);
  expect(modes(layout)).toEqual(['overlay', 'hidden']);
});
