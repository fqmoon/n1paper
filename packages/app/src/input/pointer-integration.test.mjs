// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import { CanvasInput } from './canvas-input';

const BASE = `@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0., 0., 1., 1.); }`;
const POINTER = `/* @n1paper meta
n1_animation_pointer bool true
*/
@fragment fn n1_fragment_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let p = n1_pointer();
    let previous = n1_previous_color(pos.xy);
    if (distance(pos.xy, p.position) > 5.) { return previous; }
    if (p.action == N1_ACTION_CONTACT) { return vec4f(0., 1., 0., 1.); }
    if (p.action == N1_ACTION_HOVER) { return vec4f(1., 0., 0., 1.); }
    return previous;
}`;

/** Capture the successful frame caused by the action, including rendering errors. */
function nextImage(paper, action) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Pointer integration frame timed out')); }, 3000);
    const cleanup = () => {
      clearTimeout(timer);
      paper.removeEventListener('frame', frame);
      paper.removeEventListener('rendererror', error);
    };
    const frame = () => { cleanup(); resolve(paper.captureImage()); };
    const error = (event) => { cleanup(); reject(event.error); };
    paper.addEventListener('frame', frame);
    paper.addEventListener('rendererror', error);
    try { action(); } catch (caught) { cleanup(); reject(caught); }
  });
}

function readPixel(bitmap, x, y) {
  const copy = document.createElement('canvas');
  copy.width = bitmap.width; copy.height = bitmap.height;
  const context = copy.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  return Array.from(context.getImageData(x, y, 1, 1).data);
}

test('真实 CanvasInput → SDK → 多层 GPU：暂停下 Hover、接触、resize 和离开即时更新', async () => {
  const canvas = document.createElement('canvas');
  canvas.style.width = '64px'; canvas.style.height = '64px';
  document.body.append(canvas);
  let paper; let input;
  const images = [];
  try {
    paper = await N1Paper.create({ canvas, wasmUrl, layers: [{ shaderSource: BASE }, { shaderSource: POINTER }] });
    const initial = await nextImage(paper, () => { paper.resize(128, 128); paper.animation.pause(); });
    images.push(initial);
    expect(readPixel(initial, 32, 32)).toEqual([0, 0, 255, 255]);
    const captured = new Set();
    canvas.setPointerCapture = (id) => { captured.add(id); };
    canvas.hasPointerCapture = (id) => captured.has(id);
    canvas.releasePointerCapture = (id) => { captured.delete(id); };
    input = new CanvasInput({ canvas, paper, getActiveTool: () => 'draw', getEraserWidth: () => 0.01 });
    const dispatch = (type, buttons) => {
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type, {
        pointerId: 99, pointerType: 'pen', clientX: rect.left + 16, clientY: rect.top + 16, buttons,
      }));
    };
    // No down event: the parallel Pointer path must still observe hover, and a
    // side button does not turn that hover into contact.
    const hovering = await nextImage(paper, () => dispatch('pointermove', 2));
    images.push(hovering);
    expect(readPixel(hovering, 32, 32)).toEqual([255, 0, 0, 255]);
    expect(readPixel(hovering, 60, 60)).toEqual([0, 0, 255, 255]);
    // A tip that is down without a press starts no stroke, so the host reports no
    // pointer instead of inventing contact from the button state.
    const unpressed = await nextImage(paper, () => dispatch('pointermove', 1));
    images.push(unpressed);
    expect(readPixel(unpressed, 32, 32)).toEqual([0, 0, 255, 255]);
    const contacting = await nextImage(paper, () => dispatch('pointerdown', 1));
    images.push(contacting);
    expect(readPixel(contacting, 32, 32)).toEqual([0, 255, 0, 255]);
    // Releasing inside the canvas ends the stroke and returns to hover.
    const released = await nextImage(paper, () => dispatch('pointerup', 0));
    images.push(released);
    expect(readPixel(released, 32, 32)).toEqual([255, 0, 0, 255]);
    const resized = await nextImage(paper, () => { paper.resize(192, 192); input.refreshPointer(); });
    images.push(resized);
    expect(readPixel(resized, 48, 48)).toEqual([255, 0, 0, 255]);
    expect(readPixel(resized, 32, 32)).toEqual([0, 0, 255, 255]);
    const departed = await nextImage(paper, () => canvas.dispatchEvent(new PointerEvent('pointerleave', {
      pointerId: 99, pointerType: 'pen', buttons: 0,
    })));
    images.push(departed);
    expect(readPixel(departed, 48, 48)).toEqual([0, 0, 255, 255]);
    expect(paper.animation.getTime()).toBe(0);
    expect(paper.isStrokeActive).toBe(false);

    // A source can declare Pointer yet fail compilation. Scheduling must use the
    // effective fallback pipeline rather than this rejected declaration.
    const material = paper.layers.items[1].getBrushMaterial();
    await material.setShaderSource(`${POINTER}\ninvalid_wgsl`);
    const fallback = await nextImage(paper, () => paper.requestRender()); images.push(fallback);
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getShaderCompilationDiagnostics().length).toBeGreaterThan(0);
    const requests = vi.spyOn(paper, 'requestRender');
    try {
      paper.setPointerState({ x: 40, y: 40, device: 2, action: 1, toolType: 1, toolSize: 0.002 });
      paper.clearPointerState();
      expect(requests).not.toHaveBeenCalled();
    } finally { requests.mockRestore(); }
  } finally {
    input?.destroy(); paper?.destroy();
    for (const bitmap of images) bitmap.close();
    canvas.remove();
  }
});

test('真实 SDK 非笔画层：App 拦截写入和擦除，保留 Pointer 与 Unlink 双指缩放', async () => {
  const canvas = document.createElement('canvas');
  canvas.style.width = '200px'; canvas.style.height = '100px';
  document.body.append(canvas);
  const captured = new Set();
  canvas.setPointerCapture = (id) => { captured.add(id); };
  canvas.hasPointerCapture = (id) => captured.has(id);
  canvas.releasePointerCapture = (id) => { captured.delete(id); };
  let paper; let input;
  try {
    paper = await N1Paper.create({ canvas, wasmUrl, layers: [{ shaderSource: `/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\n${BASE}` }] });
    paper.setViewLinked(false);
    paper.animation.pause();
    let tool = 'draw';
    const feedback = vi.fn();
    input = new CanvasInput({ canvas, paper, getActiveTool: () => tool, getEraserWidth: () => 0.01, onDrawingBlocked: feedback });
    const initial = paper.exportPaperFile();
    const strokeEvents = [];
    paper.addEventListener('contentchange', (event) => strokeEvents.push(event.source));
    const send = (type, pointerId = 1, x = 20) => {
      const bounds = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch', clientX: bounds.left + x, clientY: bounds.top + 20, buttons: type === 'pointerup' ? 0 : 1 }));
    };
    for (const selected of ['draw', 'erase']) {
      tool = selected;
      send('pointerdown'); send('pointermove', 1, 40); send('pointerup');
    }
    expect(paper.isStrokeActive).toBe(false);
    expect(paper.exportPaperFile()).toEqual(initial);
    expect(strokeEvents).toEqual([]);
    expect(feedback).toHaveBeenCalledWith({ reason: 'shader-does-not-accept-strokes' });
    feedback.mockClear();
    const zoomBefore = paper.getView().zoom;
    send('pointerdown'); send('pointerdown', 2, 60); send('pointermove', 2, 100);
    send('pointerup', 2, 100); send('pointerup');
    expect(paper.getView().zoom).toBeGreaterThan(zoomBefore);
    expect(paper.isStrokeActive).toBe(false);
    expect(feedback.mock.calls.every(([value]) => value === null)).toBe(true);
    expect(strokeEvents).toEqual([]);
  } finally {
    input?.destroy(); paper?.destroy(); canvas.remove();
  }
});
