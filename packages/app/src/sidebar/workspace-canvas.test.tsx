// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { Sidebar } from './sidebar';
import { WorkspaceLayout } from './workspace-layout';
import { LayerDock } from '@/paper-editor/layer-dock';
import { PaperCanvas } from '@/paper-editor/paper-canvas';
import '../style.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ paper }: { paper?: N1Paper }) {
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [trigger, setTrigger] = useState<HTMLDivElement | null>(null);
  return <OverlayStackProvider><div ref={setShell} className="app-shell">
    <WorkspaceLayout root={shell} storage={null} initialPaperOpen>
      {canvas && trigger && <Sidebar canvas={canvas} triggerRoot={trigger} onOpenReleaseNotes={() => {}} onOpenSettings={() => {}} onOpenInputGuide={() => {}} />}
      <main className="main">
        <div ref={setTrigger} className="topbar" />
        <div className="canvas-area">
          <PaperCanvas paper={paper} onCanvasReady={setCanvas} resolutionScale={1.25} activeTool="draw" eraserWidth={3} holdToEraseEnabled={false} fingerDrawingEnabled positionWindowMs={0} speedWindowMs={0} />
          {paper && <LayerDock canvas={canvas} paper={paper} canInteract={() => true} onBeforeLayerMutation={() => {}} onBeforeMaterialMutation={() => {}} />}
        </div>
      </main>
    </WorkspaceLayout>
  </div></OverlayStackProvider>;
}

async function capture(paper: N1Paper) {
  // Layout/ink already schedules its dirty frame. A clean requestRender does
  // not emit another frame; let the queued RAF submit, then read that output.
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return paper.captureImage();
}

test('real Canvas resizes, maps Pointer coordinates and renders after Dock/Overlay transitions without an extra stroke', async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const host = document.createElement('div');
  host.style.height = '100%';
  document.body.append(host);
  let root: Root | undefined;
  let paper: N1Paper | undefined;
  try {
    const resizeViewport = async (width: number) => {
      await act(async () => {
        await page.viewport(width, 800);
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
    };
    await resizeViewport(1400);
    act(() => { root = createRoot(host); root.render(<Harness />); });
    const canvas = host.querySelector<HTMLCanvasElement>('canvas')!;
    paper = await N1Paper.create({ canvas, wasmUrl, layers: [
      { shaderSource: '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }' }, {},
    ], activeLayerIndex: 1 });
    act(() => root!.render(<Harness paper={paper} />));
    const begin = vi.spyOn(paper, 'beginStroke');
    const shell = host.querySelector<HTMLElement>('.app-shell')!;
    const click = (label: string) => act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
    click('打开图层侧栏');
    await vi.waitFor(() => expect(shell.dataset.layerMode).toBe('dock'));
    const toggle = host.querySelector<HTMLElement>('.layer-dock-toggle')!;
    const dockRoot = host.querySelector<HTMLElement>('.layer-dock')!;
    const dockBody = dockRoot.querySelector<HTMLElement>('.layer-dock-body')!;
    const toggleSurface = toggle.querySelector<HTMLElement>('[data-slot="button-indicator"]')!;
    const toggleShift = () => {
      const transform = getComputedStyle(toggleSurface).transform;
      return transform === 'none' ? 0 : new DOMMatrix(transform).m41;
    };
    // The Tab stays a sibling of the presented body, so opening keeps its identity.
    expect(dockRoot.firstElementChild).toBe(toggle);
    expect(dockBody.contains(toggle)).toBe(false);
    // The programmatic opening click plays the full click sequence. Let it finish
    // before sampling, so the resize pass only proves that no residue is left.
    await vi.waitFor(() => {
      expect(toggle.hasAttribute('data-animating')).toBe(false);
      expect(toggleShift()).toBe(0);
    });
    const toggleRect = toggle.getBoundingClientRect();
    const layerSidebar = host.querySelector<HTMLElement>('.layer-sidebar')!;
    expect(document.elementFromPoint(
      toggleRect.left + toggleRect.width / 2,
      toggleRect.top + toggleRect.height / 2,
    )).toBe(toggle);
    // The hidden tail overlaps the Sidebar edge; that edge still owns its hits.
    const tailBand = document.elementFromPoint(
      layerSidebar.getBoundingClientRect().left + 2,
      toggleRect.top + toggleRect.height / 2,
    );
    expect(toggle.contains(tailBand)).toBe(false);
    expect(layerSidebar.contains(tailBand)).toBe(true);
    const checkSize = async () => {
      await vi.waitFor(() => expect(canvas.width).toBe(Math.round(canvas.clientWidth * 1.25)));
      expect(canvas.height).toBe(Math.round(canvas.clientHeight * 1.25));
      expect(host.querySelector('.layer-dock-toggle')).toBe(toggle);
      expect(toggle.hasAttribute('data-animating')).toBe(false);
      expect(toggleShift()).toBe(0);
      const bitmap = await capture(paper!);
      try { expect([bitmap.width, bitmap.height]).toEqual([canvas.width, canvas.height]); }
      finally { bitmap.close(); }
    };
    await checkSize();
    expect(canvas.clientWidth).toBe(838);
    const canvasIdentity = canvas;
    for (const width of [1000, 700, 1400]) {
      await resizeViewport(width);
      await vi.waitFor(() => expect(shell.dataset.layerMode).toBe(width === 1400 ? 'dock' : 'overlay'));
      await checkSize();
    }
    expect(host.querySelector('canvas')).toBe(canvasIdentity);
    expect(begin).not.toHaveBeenCalled();

    // Dismiss the Overlay with an entire press/release; it must never start ink.
    await resizeViewport(1000);
    await vi.waitFor(() => expect(shell.dataset.layerMode).toBe('overlay'));
    await act(async () => { await userEvent.click(canvas, { position: { x: 80, y: 100 } }); });
    expect(begin).not.toHaveBeenCalled();
    expect(shell.dataset.paperMode).toBe('dock');
    expect(shell.dataset.layerMode).toBe('hidden');
    await checkSize();
    // Dismissing through the Canvas must leave no Tab feedback behind.
    expect(host.querySelector('.layer-dock-toggle')).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('data-animating')).toBe(false);
    expect(toggleShift()).toBe(0);

    // A real second press draws at CSS-relative coordinates after the left Dock.
    const x = canvas.clientWidth / 2;
    const y = 200;
    await act(async () => {
      await userEvent.dragAndDrop(canvas, canvas, {
        sourcePosition: { x, y }, targetPosition: { x: x + 30, y }, steps: 3,
      });
    });
    expect(begin).toHaveBeenCalledOnce();
    expect(begin.mock.calls[0]![0].x).toBeCloseTo(0.5, 5);
    expect(begin.mock.calls[0]![0].y).toBeCloseTo(-y / canvas.clientWidth, 5);
    const bitmap = await capture(paper);
    try {
      const copy = document.createElement('canvas');
      copy.width = bitmap.width;
      copy.height = bitmap.height;
      const context = copy.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const pixel = context.getImageData(Math.round((x + 15) * 1.25), Math.round(y * 1.25), 1, 1).data;
      expect(pixel[0]).toBeLessThan(80);
      expect(pixel[3]).toBe(255);
    } finally { bitmap.close(); }
  } finally {
    if (root) act(() => root!.unmount());
    paper?.destroy();
    host.remove();
    vi.restoreAllMocks();
    await page.viewport(viewport.width, viewport.height);
  }
}, 20000);
