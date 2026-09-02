// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';

import { LayerStrip } from './layer-strip';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

function createLayerStrip() {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => {
    reactRoot = createRoot(root);
    reactRoot.render(<LayerStrip />);
  });
  return root.querySelector<HTMLElement>('[role="group"][aria-label="图层列表"]')!;
}

function layerButtons(strip: HTMLElement) {
  return Array.from(strip.querySelectorAll<HTMLButtonElement>('button[aria-label^="图层 "]'));
}

function openPopover() {
  return document.querySelector<HTMLElement>('[data-slot="layer-popover"][data-open]');
}

afterEach(() => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  document.body.replaceChildren();
});

test('starts with two layers and the first layer active', () => {
  const strip = createLayerStrip();
  const layers = layerButtons(strip);

  expect(layers.map((button) => button.textContent)).toEqual(['1', '2']);
  expect(layers.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
  expect(strip.firstElementChild?.lastElementChild?.getAttribute('aria-label')).toBe('添加图层');
});

test('uses a horizontally scrollable layer list', () => {
  const strip = createLayerStrip();

  expect(getComputedStyle(strip.firstElementChild!).overflowX).toBe('auto');
});

test('activates an inactive layer without opening its popover', () => {
  const strip = createLayerStrip();

  act(() => layerButtons(strip)[1].click());

  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2']);
  expect(layerButtons(strip)[1].querySelector('svg')).not.toBeNull();
  expect(openPopover()).toBeNull();
});

test('toggles the active layer popover', () => {
  const strip = createLayerStrip();
  const activeLayer = layerButtons(strip)[0];

  act(() => activeLayer.click());
  expect(openPopover()?.textContent).toContain('图层 1');
  expect(activeLayer.getAttribute('aria-expanded')).toBe('true');
  expect(activeLayer.querySelector('svg')?.className.baseVal).toContain('layerChevronOpen');

  act(() => activeLayer.click());
  expect(openPopover()).toBeNull();
  expect(activeLayer.getAttribute('aria-expanded')).toBe('false');
});

test('closes the popover when switching or adding a layer', () => {
  const strip = createLayerStrip();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

  act(() => layerButtons(strip)[0].click());
  expect(openPopover()).not.toBeNull();

  act(() => layerButtons(strip)[1].click());
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(openPopover()).toBeNull();

  act(() => layerButtons(strip)[1].click());
  expect(openPopover()).not.toBeNull();
  act(() => add.click());
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(layerButtons(strip)[2].getAttribute('aria-pressed')).toBe('true');
  expect(layerButtons(strip)[2].querySelector('svg')).not.toBeNull();
  expect(openPopover()).toBeNull();
  expect(add.parentElement?.lastElementChild).toBe(add);
  expect(add.parentElement?.lastElementChild?.textContent).toBe('+');
});

test('closes the popover with Escape or an outside click', async () => {
  const strip = createLayerStrip();
  const activeLayer = layerButtons(strip)[0];

  act(() => activeLayer.click());
  expect(openPopover()).not.toBeNull();
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(openPopover()).toBeNull();
  expect(activeLayer.getAttribute('aria-pressed')).toBe('true');
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));

  act(() => activeLayer.click());
  expect(openPopover()).not.toBeNull();
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  act(() => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(openPopover()).toBeNull();
  expect(activeLayer.getAttribute('aria-pressed')).toBe('true');
});

test('deletes the active layer, closes its popover, and activates the layer at its position', () => {
  const strip = createLayerStrip();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

  act(() => add.click());
  act(() => layerButtons(strip)[2].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 3"]')!.click());

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(openPopover()).toBeNull();
});

test('activates the next layer when deleting a middle layer', () => {
  const strip = createLayerStrip();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

  act(() => add.click());
  act(() => layerButtons(strip)[1].click());
  act(() => layerButtons(strip)[1].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 2"]')!.click());

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(openPopover()).toBeNull();
});

test('activates the next layer after deleting the first layer and can reopen its popover', () => {
  const strip = createLayerStrip();

  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!.click());

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(layerButtons(strip)[0].getAttribute('aria-pressed')).toBe('true');

  act(() => layerButtons(strip)[0].click());
  expect(openPopover()?.textContent).toContain('图层 1');
});

test('disables deletion of the last remaining layer', () => {
  const strip = createLayerStrip();

  act(() => layerButtons(strip)[0].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!.click());
  act(() => layerButtons(strip)[0].click());

  const deleteButton = document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 1"]')!;
  expect(deleteButton.disabled).toBe(true);
  act(() => deleteButton.click());

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1']);
  expect(layerButtons(strip)[0].getAttribute('aria-pressed')).toBe('true');
  expect(openPopover()).not.toBeNull();
});

test('adds a new active layer with a non-reused ID after deletion', () => {
  const strip = createLayerStrip();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

  act(() => add.click());
  act(() => layerButtons(strip)[2].click());
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Delete Layer 3"]')!.click());
  act(() => add.click());

  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(layerButtons(strip)[2].id).toBe('layer-popover-trigger-4');
});
