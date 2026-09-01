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

test('switches layers and appends consecutive additions before the add control', () => {
  const strip = createLayerStrip();
  const add = strip.querySelector<HTMLButtonElement>('[aria-label="添加图层"]')!;

  act(() => layerButtons(strip)[1].click());
  expect(layerButtons(strip).map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);

  act(() => add.click());
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3']);
  expect(layerButtons(strip)[2].getAttribute('aria-pressed')).toBe('true');

  act(() => {
    add.click();
    add.click();
  });
  expect(layerButtons(strip).map((button) => button.textContent)).toEqual(['1', '2', '3', '4', '5']);
  expect(layerButtons(strip)[4].getAttribute('aria-pressed')).toBe('true');
  expect(add.parentElement?.lastElementChild).toBe(add);
  expect(add.parentElement?.lastElementChild?.textContent).toBe('+');
});
