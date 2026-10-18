// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';

import { OverlayStackProvider, useOverlayStackLayer } from './OverlayStack';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function LayerProbe({ label, open }: { label: string; open: boolean }) {
  const layer = useOverlayStackLayer(open);
  return (
    <div
      data-layer={label}
      data-backdrop-z-index={layer?.backdrop}
      style={{ zIndex: layer?.popup }}
    />
  );
}

async function renderLayers(openA: boolean, openB: boolean, showB = true) {
  await act(async () => {
    root?.render(
      <StrictMode>
        <OverlayStackProvider>
          <LayerProbe label="A" open={openA} />
          {showB && <LayerProbe label="B" open={openB} />}
        </OverlayStackProvider>
      </StrictMode>,
    );
    await Promise.resolve();
  });
}

function layer(label: string) {
  return document.querySelector<HTMLElement>(`[data-layer="${label}"]`)!;
}

test('assigns paired layers and cleans up close, unmount, and reopen in StrictMode', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);

  await renderLayers(true, true);
  const first = layer('A');
  const second = layer('B');
  expect(Number(first.dataset.backdropZIndex)).toBe(Number(first.style.zIndex) - 1);
  expect(Number(second.style.zIndex)).toBeGreaterThan(Number(first.style.zIndex));

  await renderLayers(true, false);
  expect(layer('B').dataset.backdropZIndex).toBeUndefined();
  expect(Number(layer('A').style.zIndex)).toBe(Number(first.style.zIndex));

  await renderLayers(true, true, false);
  await renderLayers(true, true);
  expect(Number(layer('B').style.zIndex)).toBeGreaterThan(Number(layer('A').style.zIndex));
});
