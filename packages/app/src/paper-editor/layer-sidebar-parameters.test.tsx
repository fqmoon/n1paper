// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import '../style.css';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { initLocale } from '@/i18n/i18n';

import type { LayerBrushMaterial, LayerShaderMetadata, LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
import { WorkspaceLayout } from '@/sidebar/workspace-layout';
import { LayerDock } from './layer-dock';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

type FakePaper = LayerStripPaper & { replaceLayers(ids: string[], activeId?: string): void };
const COLOR_PARAMETER = 'n1_param_color';
const definitions = [
  { name: 'n1_param_size', line: 2, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 10 },
  { name: COLOR_PARAMETER, line: 3, type: 'color', defaultValue: '#000000FF', control: 'color_picker' },
] as const;

interface PaperLayout {
  readonly definitions: readonly ShaderParamDefinition[];
  initialValues(id: string): Record<string, ShaderParamValue>;
  /** Mirrors the SDK's write normalization so read-back can be exercised. */
  normalize?(name: string, value: ShaderParamValue): ShaderParamValue;
  /** Read-only Shader metadata returned for every Layer; defaults to accepting strokes. */
  metadata?: LayerShaderMetadata;
}

function createPaper(count = 2, layout?: PaperLayout): FakePaper {
  let layers: LayerStripLayer[] = [];
  let active!: LayerStripLayer;
  let nextId = count + 1;
  const listeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
  const emit = (type: 'contentchange' | 'viewchange') => listeners.get(type)?.forEach((listener) => listener());
  const activeDefinitions: readonly ShaderParamDefinition[] = layout?.definitions ?? definitions;
  const makeLayer = (id: string): LayerStripLayer & { material: LayerBrushMaterial } => {
    let values: Readonly<Record<string, ShaderParamValue>> = Object.freeze(layout?.initialValues(id) ?? {
      n1_param_size: id === 'layer-2' ? 7 : 2,
      [COLOR_PARAMETER]: '#000000FF',
    });
    const material: LayerBrushMaterial = {
      getShaderMetadata: () => layout?.metadata ?? { acceptStrokes: true },
      getParameterDefinitions: () => activeDefinitions,
      getParameterValues: () => values,
      setParameter(name, value) {
        values = Object.freeze({ ...values, [name]: layout?.normalize ? layout.normalize(name, value) : value });
        emit('contentchange');
      },
    };
    return {
      id,
      material,
      get enabled() { return true; },
      setEnabled() {},
      clear: vi.fn(() => false),
      getBrushMaterial() { return material; },
    };
  };
  layers = Array.from({ length: count }, (_, index) => makeLayer(`layer-${index + 1}`));
  active = layers[0];
  const requireCurrent = (layer: LayerStripLayer) => { if (!layers.includes(layer)) throw new RangeError('Invalid layer'); };
  const paper: FakePaper = {
    get viewLinked() { return true; },
    setViewLinked() {},
    layers: {
      get items() { return layers.slice(); }, get active() { return active; },
      add() { const layer = makeLayer(`layer-${nextId++}`); layers = [...layers, layer]; emit('contentchange'); return layer; },
      remove(layer) { requireCurrent(layer); if (layers.length <= 1) throw new RangeError('Layer collection must contain at least one layer'); const index = layers.indexOf(layer); const wasActive = active === layer; layers = layers.filter((candidate) => candidate !== layer); if (wasActive) active = layers[Math.min(index, layers.length - 1)]; emit('contentchange'); if (wasActive) emit('viewchange'); },
      move(layer, index) { requireCurrent(layer); const old = layers.indexOf(layer); if (index === old) return false; layers.splice(old, 1); layers.splice(index, 0, layer); emit('contentchange'); return true; },
      async duplicate(layer) { requireCurrent(layer); const copy = makeLayer(`layer-${nextId++}`); layers.splice(layers.indexOf(layer) + 1, 0, copy); active = copy; emit('contentchange'); emit('viewchange'); return copy; },
      activate(layer) { requireCurrent(layer); if (active === layer) return; active = layer; emit('viewchange'); },
    },
    addEventListener(type, listener) { const set = listeners.get(type) ?? new Set(); set.add(listener); listeners.set(type, set); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    replaceLayers(ids, activeId = ids[0]) { layers = ids.map(makeLayer); active = layers.find((layer) => layer.id === activeId) ?? layers[0]; emit('contentchange'); emit('viewchange'); },
  };
  return paper;
}

function SidebarHarness({ paper, canInteract = () => true, beforeMutation = () => {} }: { paper: LayerStripPaper; canInteract?: () => boolean; beforeMutation?: () => void }) {
  return <OverlayStackProvider><WorkspaceLayout root={null} initialPaperOpen={false}><LayerDock paper={paper} canvas={null} canInteract={canInteract}
    onBeforeLayerMutation={() => {}} onBeforeMaterialMutation={beforeMutation} /></WorkspaceLayout></OverlayStackProvider>;
}

function mount(paper = createPaper(), options: { canInteract?: () => boolean; beforeMutation?: () => void } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => { reactRoot = createRoot(root); reactRoot.render(<SidebarHarness paper={paper} {...options} />); });
  return { paper, root };
}
function trigger(root: HTMLElement) { return root.querySelector<HTMLButtonElement>('.layer-dock-toggle')!; }
function section() { return document.querySelector<HTMLElement>('.layer-section'); }
// The UI shows only the tail after the shared n1_param_ prefix; data, ids and
// writes keep the full parameter name.
function tail(name: string) {
  return name.replace(/^n1_param_/, '');
}
function input(name: string) {
  return document.querySelector<HTMLInputElement>(`input[aria-label="${tail(name)}"]`)!;
}
function controlFor(name: string) {
  return document.querySelector<HTMLElement>(`button[aria-label="${tail(name)}"], input[aria-label="${tail(name)}"]`);
}
function enter(inputElement: HTMLInputElement, value: string) {
  act(() => {
    inputElement.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(inputElement, value);
    inputElement.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

// Slider parameters are a button role=slider named by the row label.
function slider(name: string) {
  return document.querySelector<HTMLButtonElement>(`button[role="slider"][aria-label="${tail(name)}"]`);
}
// All numeric parameters use the same button, so typed input happens in its in-place editor.
function numericEditor(name: string) {
  act(() => slider(name)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  return input(name);
}
function pressKey(element: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => element.dispatchEvent(event));
  return event;
}

function pointerEvent(type: string, options: PointerEventInit = {}) {
  return new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, ...options });
}
function startSliderDrag(control: HTMLButtonElement, x: number, pointerId = 1, pointerType = 'mouse') {
  const captured = new Set<number>();
  control.setPointerCapture = vi.fn((id: number) => { captured.add(id); });
  control.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  control.releasePointerCapture = vi.fn((id: number) => { captured.delete(id); });
  control.dispatchEvent(pointerEvent('pointerdown', { pointerId, pointerType, button: 0, clientX: x }));
  return captured;
}
function moveSlider(control: HTMLButtonElement, x: number, pointerId = 1, pointerType = 'mouse') {
  control.dispatchEvent(pointerEvent('pointermove', { pointerId, pointerType, button: 0, clientX: x }));
}
function endSlider(control: HTMLButtonElement, type: 'pointerup' | 'pointercancel' | 'lostpointercapture' = 'pointerup', pointerId = 1) {
  control.dispatchEvent(pointerEvent(type, { pointerId }));
}

const FLOW_PARAMETER = 'n1_param_flow';
function sliderDefinitions(): readonly ShaderParamDefinition[] {
  return [{ name: FLOW_PARAMETER, line: 1, type: 'f32', defaultValue: 0.5, control: 'number', min: 0, max: 1 }];
}
function sliderLayout(): PaperLayout {
  return {
    definitions: sliderDefinitions(),
    initialValues: (id) => ({ [FLOW_PARAMETER]: id === 'layer-2' ? 0.8 : 0.5 }),
    normalize: (name, value) => name === FLOW_PARAMETER ? Math.fround(value as number) : value,
  };
}

function colorEntry(name = COLOR_PARAMETER) {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="编辑 ${tail(name)}"]`);
}
function colorPopover(name = COLOR_PARAMETER) {
  return document.querySelector<HTMLElement>(`[data-slot="shader-color-popover"][data-open][aria-label="${tail(name)} 颜色面板"]`);
}
function anyColorPopover() { return document.querySelector<HTMLElement>('[data-slot="shader-color-popover"]'); }
function openColorPanel(name = COLOR_PARAMETER) { act(() => { colorEntry(name)!.click(); }); }
function closeColorPanel(name = COLOR_PARAMETER) {
  const close = colorPopover(name)?.querySelector<HTMLButtonElement>(`[aria-label="关闭 ${tail(name)} 颜色面板"]`);
  act(() => { close!.click(); });
}
function alphaSlider(name = COLOR_PARAMETER) {
  return colorPopover(name)?.querySelector<HTMLElement>('[role="slider"][aria-label="Alpha"]') ?? null;
}

afterEach(async () => {
  if (reactRoot) act(() => reactRoot?.unmount());
  reactRoot = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await page.viewport(414, 896);
});

test('renders shader parameters and updates the active Material through guarded mutation', () => {
  const beforeMutation = vi.fn();
  const { paper, root } = mount(createPaper(), { beforeMutation });
  act(() => trigger(root).click());
  expect(controlFor('n1_param_size')).not.toBeNull();
  expect(colorEntry()).not.toBeNull();
  expect(colorEntry()!.textContent).toBe('');
  const colorRow = colorEntry()!.closest<HTMLElement>('[role="group"]')!;
  expect(colorRow.getAttribute('aria-label')).toBe(tail(COLOR_PARAMETER));
  expect(colorRow.querySelector<HTMLElement>('span[id$="-label"]')?.textContent).toBe(tail(COLOR_PARAMETER));
  expect(input(`${COLOR_PARAMETER} HEX`)).toBeNull();

  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  expect(input(`${COLOR_PARAMETER} HEX`).value).toBe('#000000FF');
  const material = paper.layers.active.getBrushMaterial();
  const setParameter = vi.spyOn(material, 'setParameter');
  enter(input(`${COLOR_PARAMETER} HEX`), '#12345680');
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(setParameter).toHaveBeenCalledWith(COLOR_PARAMETER, '#12345680');
  expect(input(`${COLOR_PARAMETER} HEX`).value).toBe('#12345680');
});

test('shows parameter help for its Layer and removes the popup when that Layer is deleted', async () => {
  const description = '此图层的大小，范围 0–10。';
  const paper = createPaper(2, {
    definitions: [{ ...definitions[0], description: description }],
    initialValues: () => ({ n1_param_size: 2 }),
  });
  const { root } = mount(paper);
  const original = paper.layers.items[0];
  const setParameter = vi.spyOn(original.getBrushMaterial(), 'setParameter');
  act(() => trigger(root).click());
  const help = section()!.querySelector<HTMLButtonElement>('[aria-label="size说明"]')!;
  const control = section()!.querySelector<HTMLElement>('[role="slider"]')!;
  expect(document.getElementById(control.getAttribute('aria-describedby')!)?.textContent).toBe(description);
  act(() => help.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent).toBe(description));
  expect(setParameter).not.toHaveBeenCalled();
  act(() => paper.layers.remove(original));
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
});

test('remounts parameter controls and closes the nested color panel when Material definitions change', () => {
  const { paper, root } = mount();
  const material = paper.layers.active.getBrushMaterial();
  let currentDefinitions: readonly ShaderParamDefinition[] = definitions;
  vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => currentDefinitions);
  const setParameter = vi.spyOn(material, 'setParameter');
  act(() => trigger(root).click());
  const editor = numericEditor('n1_param_size');
  enter(editor, '12');
  expect(editor.value).toBe('12');
  expect(setParameter).not.toHaveBeenCalled();
  openColorPanel();
  expect(colorPopover()).not.toBeNull();

  currentDefinitions = [{ name: 'n1_param_size', line: 1, type: 'i32', defaultValue: 2, control: 'number', min: 0, max: 10 }];
  act(() => { paper.layers.add(); });
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
  const changedControl = slider('n1_param_size')!;
  expect(changedControl.getAttribute('role')).toBe('slider');
  expect(changedControl.getAttribute('aria-valuemin')).toBe('0');
  expect(changedControl.getAttribute('aria-valuemax')).toBe('10');
  expect(changedControl.getAttribute('aria-valuenow')).toBe('2');
  expect(setParameter).not.toHaveBeenCalled();
});

test('inner close and Escape only close the nested panel and restore focus to its entry', async () => {
  const { root } = mount();
  act(() => trigger(root).click());
  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  closeColorPanel();
  expect(colorPopover()).toBeNull();
  expect(section()).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(colorEntry()));

  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  const hex = input(`${COLOR_PARAMETER} HEX`);
  act(() => { hex.focus(); hex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(colorPopover()).toBeNull();
  expect(section()).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(colorEntry()));
});

test('external parameter updates refresh the color controls without closing the nested panel', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());
  openColorPanel();
  const panel = colorPopover();
  expect(panel).not.toBeNull();

  act(() => paper.layers.active.getBrushMaterial().setParameter(COLOR_PARAMETER, '#12345678'));
  expect(colorPopover()).toBe(panel);
  expect(input(`${COLOR_PARAMETER} HEX`).value).toBe('#12345678');
  act(() => paper.layers.active.getBrushMaterial().setParameter('n1_param_size', 6));
  expect(colorPopover()).toBe(panel);
});

test('interaction lock closes the nested color panel and blocks further writes', () => {
  let allowed = true;
  const { paper, root } = mount(createPaper(), { canInteract: () => allowed });
  act(() => trigger(root).click());
  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');

  allowed = false;
  act(() => material.setParameter('n1_param_size', 5));
  write.mockClear();
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
  expect(slider('n1_param_size')!.disabled).toBe(true);
  const lockedControl = slider('n1_param_size')!;
  pressKey(lockedControl, 'ArrowRight');
  act(() => lockedControl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  expect(slider('n1_param_size')).toBe(lockedControl);
  expect(write).not.toHaveBeenCalled();
});

test.each(['mouse', 'touch'])('alpha slider updates the Material while dragging with %s', (inputType) => {
  const { paper, root } = mount();
  const material = paper.layers.active.getBrushMaterial();
  act(() => trigger(root).click());
  openColorPanel();
  const slider = alphaSlider()!;
  const rect = slider.getBoundingClientRect();
  const point = (fraction: number) => ({ clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height / 2 });
  const sendTouch = (type: string, fraction: number) => {
    const position = point(fraction);
    // Synthetic Touch coordinates are independent; react-colorful reads pageX/pageY.
    const contact = new Touch({ identifier: 10, target: slider, ...position, pageX: position.clientX + window.scrollX, pageY: position.clientY + window.scrollY });
    const ended = type === 'touchend';
    (type === 'touchstart' ? slider : window).dispatchEvent(new TouchEvent(type, {
      bubbles: true, cancelable: true, touches: ended ? [] : [contact], changedTouches: [contact],
    }));
  };
  act(() => {
    if (inputType === 'mouse') slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, ...point(0.5) }));
    else sendTouch('touchstart', 0.5);
  });
  expect(material.getParameterValues()[COLOR_PARAMETER]).toBe('#00000080');
  act(() => {
    if (inputType === 'mouse') window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, ...point(0.25) }));
    else sendTouch('touchmove', 0.25);
  });
  expect(material.getParameterValues()[COLOR_PARAMETER]).toBe('#00000040');
  act(() => {
    if (inputType === 'mouse') window.dispatchEvent(new MouseEvent('mouseup'));
    else sendTouch('touchend', 0.25);
  });
});

test('writes f32 slider changes through Math.fround without aborting a continuous multi-segment drag', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 1);
    moveSlider(control, rect.left + 2);
    moveSlider(control, rect.left + 3);
    endSlider(control);
  });
  // Every segment must survive the synchronous read-back, not just the first.
  expect(write).toHaveBeenCalledTimes(3);
  const stored = material.getParameterValues()[FLOW_PARAMETER] as number;
  expect(stored).toBe(Math.fround(stored));
  for (const [, value] of write.mock.calls) expect(value).toBe(Math.fround(value as number));
  expect(Number(control.getAttribute('aria-valuenow'))).toBeCloseTo(stored, 4);
});

test('ends a slider drag when the Material definitions change', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  let currentDefinitions: readonly ShaderParamDefinition[] = sliderDefinitions();
  vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => currentDefinitions);
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const oldControl = slider(FLOW_PARAMETER)!;
  const oldRect = oldControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(oldControl, oldRect.left);
    moveSlider(oldControl, oldRect.left + 20);
  });
  expect(write).toHaveBeenCalledOnce();

  currentDefinitions = [...currentDefinitions];
  act(() => { paper.layers.add(); });
  const newControl = slider(FLOW_PARAMETER)!;
  expect(newControl).not.toBe(oldControl);
  act(() => moveSlider(oldControl, oldRect.left + 40));
  expect(write).toHaveBeenCalledOnce();
});

test('ends a slider drag when the Material is replaced and cannot write through either target', () => {
  const paper = createPaper(1, sliderLayout());
  const originalWrite = vi.spyOn(paper.layers.active.getBrushMaterial(), 'setParameter');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const oldControl = slider(FLOW_PARAMETER)!;
  const oldRect = oldControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(oldControl, oldRect.left);
    moveSlider(oldControl, oldRect.left + 20);
  });
  expect(originalWrite).toHaveBeenCalledOnce();

  const replacementDefinitions = sliderDefinitions();
  const replacementValues = Object.freeze({ [FLOW_PARAMETER]: 0.25 });
  const replacementWrite = vi.fn();
  const replacement: LayerBrushMaterial = {
    getShaderMetadata: () => ({ acceptStrokes: true }),
    getParameterDefinitions: () => replacementDefinitions,
    getParameterValues: () => replacementValues,
    setParameter: replacementWrite,
  };
  vi.spyOn(paper.layers.active, 'getBrushMaterial').mockReturnValue(replacement);
  act(() => { paper.layers.add(); });
  const newControl = slider(FLOW_PARAMETER)!;
  expect(newControl).not.toBe(oldControl);

  act(() => moveSlider(oldControl, oldRect.left + 40));
  expect(replacementWrite).not.toHaveBeenCalled();
  expect(originalWrite).toHaveBeenCalledOnce();
});

test('a definitions change inside beforeMutation blocks the stale slider write', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  let currentDefinitions: readonly ShaderParamDefinition[] = sliderDefinitions();
  vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => currentDefinitions);
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper, { beforeMutation: () => { currentDefinitions = [...currentDefinitions]; } });
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
    endSlider(control);
  });
  expect(write).not.toHaveBeenCalled();
});

test('closing the Sidebar ends a slider drag and an immediate reopen never resumes it', async () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  const toggle = trigger(root);
  act(() => toggle.click());
  const sectionElement = section()!;
  await vi.waitFor(() => expect(sectionElement.getBoundingClientRect().width).toBeGreaterThan(0));
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
  });
  expect(write).toHaveBeenCalledOnce();

  act(() => toggle.click());
  expect(section()).toBeNull();
  expect(sectionElement.isConnected).toBe(false);
  // A detached control cannot continue its previous drag.
  act(() => moveSlider(control, rect.left + 40));
  expect(write).toHaveBeenCalledOnce();

  act(() => toggle.click());
  expect(section()).not.toBe(sectionElement);
  act(() => moveSlider(control, rect.left + 60));
  expect(write).toHaveBeenCalledOnce();

  const reopened = slider(FLOW_PARAMETER)!;
  const reopenedRect = reopened.getBoundingClientRect();
  act(() => {
    startSliderDrag(reopened, reopenedRect.left);
    moveSlider(reopened, reopenedRect.left + 20);
    endSlider(reopened);
  });
  expect(write).toHaveBeenCalledTimes(2);
});

test('an interaction lock ends a slider drag and blocks restarting it', () => {
  let allowed = true;
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper, { canInteract: () => allowed });
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
  });
  expect(write).toHaveBeenCalledOnce();

  allowed = false;
  act(() => moveSlider(control, rect.left + 40));
  expect(write).toHaveBeenCalledOnce();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 60);
    endSlider(control);
  });
  expect(write).toHaveBeenCalledOnce();
});

test('a missing or throwing current-value read leaves the slider inert without a fallback write', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const reads = vi.spyOn(material, 'getParameterValues');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();

  reads.mockReturnValue(Object.freeze({}));
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 40);
    endSlider(control);
  });
  expect(write).not.toHaveBeenCalled();

  reads.mockImplementation(() => { throw new Error('Material is no longer available'); });
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 40);
    endSlider(control);
  });
  expect(write).not.toHaveBeenCalled();
});

test('a rejected slider write ends the drag instead of retrying a stale value', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter').mockImplementation(() => undefined);
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
    moveSlider(control, rect.left + 40);
    moveSlider(control, rect.left + 60);
    endSlider(control);
  });
  expect(write).toHaveBeenCalledOnce();
  expect(material.getParameterValues()[FLOW_PARAMETER]).toBe(0.5);
});

test('a failing slider write reports in the Sidebar error region', () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  vi.spyOn(material, 'setParameter').mockImplementation(() => { throw new Error('Material is no longer available'); });
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
    endSlider(control);
  });
  expect(section()?.querySelector('[role="alert"]')?.textContent).toBe('Material is no longer available');
});

test('a replaced paper prop redirects reads and writes without touching the still-usable old paper', () => {
  const paperA = createPaper(1, sliderLayout());
  const paperB = createPaper(1, sliderLayout());
  const materialA = paperA.layers.active.getBrushMaterial();
  const materialB = paperB.layers.active.getBrushMaterial();
  const writeA = vi.spyOn(materialA, 'setParameter');
  const writeB = vi.spyOn(materialB, 'setParameter');
  const { root } = mount(paperA);
  act(() => trigger(root).click());
  const oldControl = slider(FLOW_PARAMETER)!;
  const oldRect = oldControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(oldControl, oldRect.left);
    moveSlider(oldControl, oldRect.left + 20);
  });
  expect(writeA).toHaveBeenCalledOnce();
  const valueAfterFirst = materialA.getParameterValues()[FLOW_PARAMETER];

  act(() => { reactRoot!.render(<SidebarHarness paper={paperB} />); });
  act(() => trigger(root).click());
  const newControl = slider(FLOW_PARAMETER)!;
  expect(newControl).not.toBe(oldControl);
  // Only the Sidebar props changed; the old paper stays active and usable.
  expect(paperA.layers.active.getBrushMaterial()).toBe(materialA);
  act(() => moveSlider(oldControl, oldRect.left + 40));
  expect(writeA).toHaveBeenCalledOnce();
  expect(writeB).not.toHaveBeenCalled();

  const newRect = newControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(newControl, newRect.left);
    moveSlider(newControl, newRect.left + 20);
    endSlider(newControl);
  });
  expect(writeB).toHaveBeenCalledOnce();
  expect(writeA).toHaveBeenCalledOnce();
  expect(materialA.getParameterValues()[FLOW_PARAMETER]).toBe(valueAfterFirst);

  // Returning to the original paper starts a fresh lifecycle, not the old session.
  act(() => { reactRoot!.render(<SidebarHarness paper={paperA} />); });
  act(() => trigger(root).click());
  const reopened = slider(FLOW_PARAMETER)!;
  const reopenedRect = reopened.getBoundingClientRect();
  act(() => {
    startSliderDrag(reopened, reopenedRect.left);
    moveSlider(reopened, reopenedRect.left + 30);
    endSlider(reopened);
  });
  expect(writeA).toHaveBeenCalledTimes(2);
});

test('a throwing target getter makes the slider inert instead of escaping to the event source', () => {
  const paper = createPaper(1, sliderLayout());
  const layer = paper.layers.active;
  const material = layer.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();

  const getBrushMaterial = vi.spyOn(layer, 'getBrushMaterial').mockImplementation(() => {
    throw new Error('Layer is no longer available');
  });
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 40);
    endSlider(control);
  });
  expect(write).not.toHaveBeenCalled();
  getBrushMaterial.mockRestore();

  const getParameterDefinitions = vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => {
    throw new Error('Material is no longer available');
  });
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 40);
    endSlider(control);
  });
  expect(write).not.toHaveBeenCalled();
  getParameterDefinitions.mockRestore();
});

test('a slider edit cancels on Escape without closing the Sidebar and is discarded when the Sidebar closes', async () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  const toggle = trigger(root);
  act(() => toggle.click());
  const sectionElement = section()!;
  await vi.waitFor(() => expect(sectionElement.getBoundingClientRect().width).toBeGreaterThan(0));

  // The editor replaces the whole slider button while keeping the accessible name and id.
  const control = slider(FLOW_PARAMETER)!;
  act(() => control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  const editor = input(FLOW_PARAMETER)!;
  expect(editor.tagName).toBe('INPUT');
  expect(editor.type).toBe('text');
  expect(editor.getAttribute('aria-label')).toBe(tail(FLOW_PARAMETER));
  expect(editor.id).toBe(control.id);
  expect(slider(FLOW_PARAMETER)).toBeNull();

  // Escape cancels the valid draft while leaving the Sidebar open.
  enter(editor, '0.75');
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => editor.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(controlFor(FLOW_PARAMETER)!.tagName).toBe('BUTTON');
  expect(section()).toBe(sectionElement);
  expect(write).not.toHaveBeenCalled();

  // Closing the Sidebar abandons the open draft instead of committing it.
  act(() => slider(FLOW_PARAMETER)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  enter(input(FLOW_PARAMETER), '0.75');
  act(() => toggle.click());
  expect(section()).toBeNull();
  expect(write).not.toHaveBeenCalled();

  // Reopening starts a fresh control, and a valid edit still commits exactly once.
  act(() => toggle.click());
  expect(section()).not.toBeNull();
  expect(controlFor(FLOW_PARAMETER)!.tagName).toBe('BUTTON');
  act(() => slider(FLOW_PARAMETER)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  enter(input(FLOW_PARAMETER), '0.75');
  const commit = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  act(() => input(FLOW_PARAMETER).dispatchEvent(commit));
  expect(write).toHaveBeenCalledExactlyOnceWith(FLOW_PARAMETER, 0.75);
  expect(material.getParameterValues()[FLOW_PARAMETER]).toBe(0.75);
});

test('Sidebar color editing stays bound to its Layer across active Layer changes', () => {
  const { paper, root } = mount();
  const target = paper.layers.items[0];
  const other = paper.layers.items[1];
  const targetWrite = vi.spyOn(target.getBrushMaterial(), 'setParameter');
  const otherWrite = vi.spyOn(other.getBrushMaterial(), 'setParameter');
  act(() => paper.layers.activate(other));
  act(() => trigger(root).click());
  openColorPanel();
  const picker = colorPopover();
  enter(input(`${COLOR_PARAMETER} HEX`), '#12345680');
  act(() => paper.layers.activate(target));
  expect(colorPopover()).toBe(picker);
  enter(input(`${COLOR_PARAMETER} HEX`), '#ABCDEF80');
  expect(targetWrite).toHaveBeenLastCalledWith(COLOR_PARAMETER, '#ABCDEF80');
  expect(otherWrite).not.toHaveBeenCalled();
  expect(target.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#ABCDEF80');
});

test.each(['remove', 'replace'] as const)('Layer %s during stroke completion blocks stale color and numeric writes', (change) => {
  const paper = createPaper();
  const target = paper.layers.items[0];
  const targetWrite = vi.spyOn(target.getBrushMaterial(), 'setParameter');
  const otherWrite = vi.spyOn(paper.layers.items[1].getBrushMaterial(), 'setParameter');
  const { root } = mount(paper, { beforeMutation: () => {
    if (change === 'remove') paper.layers.remove(target);
    else paper.replaceLayers(['layer-1', 'layer-2']);
  } });
  act(() => trigger(root).click());
  openColorPanel();
  enter(input(`${COLOR_PARAMETER} HEX`), '#12345680');
  expect(targetWrite).not.toHaveBeenCalled();
  expect(otherWrite).not.toHaveBeenCalled();
  expect(colorPopover()).toBeNull();
  const staleSlider = slider('n1_param_size')!;
  const currentWrite = vi.spyOn(paper.layers.items[0].getBrushMaterial(), 'setParameter');
  act(() => paper.replaceLayers(['layer-1', 'layer-2']));
  pressKey(staleSlider, 'ArrowRight');
  expect(currentWrite).not.toHaveBeenCalled();
  expect(paper.layers.items[0].getBrushMaterial().getParameterValues().n1_param_size).toBe(2);
});

test.each(['sidebar', 'layer', 'material'] as const)('closing or replacing the color target ends its pointer drag: %s', (change) => {
  const { paper, root } = mount();
  const layer = paper.layers.items[0];
  const material = layer.getBrushMaterial();
  act(() => trigger(root).click());
  openColorPanel();
  const control = alphaSlider()!;
  const rect = control.getBoundingClientRect();
  act(() => control.dispatchEvent(new MouseEvent('mousedown', {
    bubbles: true, buttons: 1, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
  })));
  const acceptedValue = material.getParameterValues()[COLOR_PARAMETER];
  const write = vi.spyOn(material, 'setParameter');
  const otherWrite = vi.spyOn(paper.layers.items[1].getBrushMaterial(), 'setParameter');
  const replacementWrite = vi.fn();
  const replacementValues = Object.freeze({ n1_param_size: 2, [COLOR_PARAMETER]: '#ABCDEF80' });
  act(() => {
    if (change === 'sidebar') trigger(root).click();
    else if (change === 'layer') paper.replaceLayers(['layer-1', 'layer-2']);
    else {
      vi.spyOn(layer, 'getBrushMaterial').mockReturnValue({
        getShaderMetadata: () => ({ acceptStrokes: true }),
        getParameterDefinitions: () => definitions,
        getParameterValues: () => replacementValues,
        setParameter: replacementWrite,
      });
      paper.layers.add();
    }
  });
  expect(colorPopover()).toBeNull();
  act(() => {
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: rect.left, clientY: rect.top }));
    window.dispatchEvent(new MouseEvent('mouseup'));
  });
  expect(write).not.toHaveBeenCalled();
  expect(otherWrite).not.toHaveBeenCalled();
  expect(replacementWrite).not.toHaveBeenCalled();
  expect(material.getParameterValues()[COLOR_PARAMETER]).toBe(acceptedValue);
});

function metadataPaper(metadata: LayerShaderMetadata) {
  return createPaper(1, {
    definitions,
    initialValues: () => ({ n1_param_size: 2, [COLOR_PARAMETER]: '#000000FF' }),
    metadata,
  });
}

test('shows the declared effect name and description in the Layer title and the effect row', async () => {
  const name = '墨水晕染';
  const description = '让笔迹边缘柔化，并保留纸面纹理。';
  const { root } = mount(metadataPaper({ acceptStrokes: true, name: name, description: description }));
  act(() => trigger(root).click());
  const sectionElement = section()!;
  expect(sectionElement.getAttribute('aria-label')).toBe(`图层 0 · ${name}`);
  expect(sectionElement.querySelector('.layer-section-name-id')?.textContent).toBe('图层 0');
  expect(sectionElement.querySelector('.layer-section-name')?.textContent).toBe(` · ${name}`);
  // The name replaces the placeholder on the single effect row, and nothing repeats below it.
  const header = sectionElement.querySelector<HTMLElement>('.layer-section-shader-header')!;
  const title = header.querySelector<HTMLElement>('.layer-section-shader-title')!;
  expect(title.textContent).toBe(name);
  expect(title.title).toBe(name);
  expect(sectionElement.querySelector('.layer-section-shader-meta')).toBeNull();
  // The group name and the expand/collapse entry point carry the same text as the visible row.
  expect(sectionElement.querySelector('.layer-section-toggle')?.getAttribute('aria-label')).toBe(`折叠图层 0 · ${name}`);

  const help = header.querySelector<HTMLButtonElement>(`[aria-label="${name}说明"]`)!;
  expect(help).not.toBeNull();
  act(() => title.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent).toBe(description));
  act(() => title.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"]')).toBeNull());
  act(() => help.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent).toBe(description));
});

test('selects the effect name and description for the resolved interface language, falling back to the untagged default', async () => {
  const readEffect = async (languages: readonly string[], metadata: LayerShaderMetadata) => {
    initLocale(null, languages);
    const { root } = mount(metadataPaper(metadata));
    act(() => trigger(root).click());
    const sectionElement = section()!;
    const title = sectionElement.querySelector<HTMLElement>('.layer-section-shader-title')?.textContent ?? '';
    let description = '';
    const help = sectionElement.querySelector<HTMLButtonElement>('[aria-label$="说明"], [aria-label$=" help"]');
    if (help) {
      act(() => help.click());
      await vi.waitFor(() => {
        description = document.querySelector('[data-slot="help-popover"][data-open]')?.textContent ?? '';
        expect(description).not.toBe('');
      });
    }
    act(() => reactRoot?.unmount());
    reactRoot = undefined;
    document.body.replaceChildren();
    return { title, description };
  };
  const declared: LayerShaderMetadata = {
    acceptStrokes: true,
    name: 'Ink Bloom',
    name_zh_hans: '墨水晕染',
    description: 'Softens stroke edges.',
    description_zh_hans: '柔化笔迹边缘。',
  };
  try {
    expect(await readEffect(['en-US'], declared)).toEqual({ title: 'Ink Bloom', description: 'Softens stroke edges.' });
    expect(await readEffect(['zh-CN'], declared)).toEqual({ title: '墨水晕染', description: '柔化笔迹边缘。' });
    // Missing variant falls back to the untagged default; a variant-only declaration shows to every reader.
    expect(await readEffect(['zh-CN'], { acceptStrokes: true, name: 'Ink Only', description: 'Default only.' }))
      .toEqual({ title: 'Ink Only', description: 'Default only.' });
    expect(await readEffect(['en-US'], { acceptStrokes: true, name_zh_hans: '只有简体', description_zh_hans: '只有简体说明。' }))
      .toEqual({ title: '只有简体', description: '只有简体说明。' });
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('keeps the effect row identical to the original when only a description is declared', () => {
  const description = '只有说明，没有名称。';
  const { root } = mount(metadataPaper({ acceptStrokes: true, description: description }));
  act(() => trigger(root).click());
  const sectionElement = section()!;
  expect(sectionElement.getAttribute('aria-label')).toBe('图层 0');
  expect(sectionElement.querySelector('.layer-section-name')).toBeNull();
  // A description without a name keeps the placeholder: no name text and no help chip.
  expect(sectionElement.querySelector('.layer-section-shader-meta')).toBeNull();
  expect(sectionElement.querySelector('[aria-label$="说明"]')).toBeNull();
  // The row is the original placeholder plus the two entry points.
  const header = sectionElement.querySelector<HTMLElement>('.layer-section-shader-header')!;
  expect(header.children).toHaveLength(2);
  expect(header.querySelector('.layer-section-shader-title')?.textContent).toBe('渲染效果');
  const actions = header.querySelector<HTMLElement>('.layer-section-shader-actions')!;
  expect([...actions.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')))
    .toEqual(['打开图层 0 模板库', '编辑图层 0 Shader']);
});

test('keeps the effect row identical to the original when the Shader declares neither name nor description', () => {
  const { root } = mount(createPaper(1));
  act(() => trigger(root).click());
  const sectionElement = section()!;
  expect(sectionElement.getAttribute('aria-label')).toBe('图层 0');
  expect(sectionElement.querySelector('.layer-section-label')?.textContent).toBe('图层 0');
  expect(sectionElement.querySelector('.layer-section-name')).toBeNull();
  // No metadata and no help chip at all.
  expect(sectionElement.querySelector('.layer-section-shader-meta')).toBeNull();
  expect(sectionElement.querySelector('[aria-label$="说明"]')).toBeNull();
  // The row is the original placeholder plus the two entry points.
  const header = sectionElement.querySelector<HTMLElement>('.layer-section-shader-header')!;
  expect(header.children).toHaveLength(2);
  expect(header.querySelector('.layer-section-shader-title')?.textContent).toBe('渲染效果');
  const actions = header.querySelector<HTMLElement>('.layer-section-shader-actions')!;
  expect([...actions.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')))
    .toEqual(['打开图层 0 模板库', '编辑图层 0 Shader']);
});

test('names the layer title activation and action controls according to the visible title', () => {
  const name = '超长名称的墨水晕染效果';
  const { root } = mount(metadataPaper({ acceptStrokes: true, name: name }));
  act(() => trigger(root).click());
  const sectionElement = section()!;
  // The activation control carries the visible title, including the effect name.
  expect(sectionElement.querySelector<HTMLElement>('.layer-section-activate')?.getAttribute('aria-label'))
    .toBe(`激活图层 0 · ${name}`);
  const labels = [
    '上移图层 0', '下移图层 0', '复制图层 0',
    '清空图层 0', '删除图层 0', '编辑图层 0 Shader', '打开图层 0 模板库',
  ];
  for (const label of labels) {
    const control = sectionElement.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    expect(control, label).not.toBeNull();
    expect(control!.getAttribute('aria-label')).not.toContain(name);
  }
  // The visible title, the activation and collapse controls, and the Section group name carry the effect name.
  expect(sectionElement.getAttribute('aria-label')).toBe(`图层 0 · ${name}`);
});

test('wraps a long declared name on the effect row up to three lines beside the entry points', async () => {
  await page.viewport(360, 800);
  const name = '超长名称的墨水晕染效果渲染管线说明'.repeat(3);
  const { root } = mount(metadataPaper({ acceptStrokes: true, name: name, description: '说明文本。' }));
  act(() => trigger(root).click());
  const sectionElement = section()!;
  const shaderHeader = sectionElement.querySelector<HTMLElement>('.layer-section-shader-header')!;
  const nameText = shaderHeader.querySelector<HTMLElement>('.layer-section-shader-title')!;
  // The name takes the placeholder's slot; no second row repeats it.
  expect(nameText.textContent).toBe(name);
  expect(sectionElement.querySelector('.layer-section-shader-meta')).toBeNull();
  // Very long names wrap up to three lines and then truncate with an ellipsis.
  expect(shaderHeader.scrollWidth).toBeLessThanOrEqual(shaderHeader.clientWidth);
  expect(nameText.scrollWidth).toBeLessThanOrEqual(nameText.clientWidth + 1);
  expect(nameText.scrollHeight).toBeGreaterThan(nameText.clientHeight);
  expect(getComputedStyle(nameText).webkitLineClamp).toBe('3');
  expect(getComputedStyle(nameText).whiteSpace).toBe('normal');
  expect(getComputedStyle(nameText).overflow).toBe('hidden');
  // The help chip and both entry points stay on the same row as the name.
  const help = shaderHeader.querySelector<HTMLElement>('[aria-label$="说明"]')!;
  expect(help).not.toBeNull();
  const nameRect = nameText.getBoundingClientRect();
  const helpRect = help.getBoundingClientRect();
  const actionsRect = shaderHeader.querySelector<HTMLElement>('.layer-section-shader-actions')!.getBoundingClientRect();
  expect(helpRect.top).toBeLessThan(nameRect.bottom);
  expect(helpRect.bottom).toBeGreaterThan(nameRect.top);
  expect(nameRect.right).toBeLessThanOrEqual(helpRect.left + 1);
  expect(helpRect.right).toBeLessThanOrEqual(actionsRect.left + 1);
  expect(actionsRect.right).toBeLessThanOrEqual(shaderHeader.getBoundingClientRect().right + 1);
  expect([...shaderHeader.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')))
    .toEqual([`${name}说明`, '打开图层 0 模板库', '编辑图层 0 Shader']);
});

test('shows a long English effect title across two lines without truncation', async () => {
  await page.viewport(360, 800);
  const name = 'Cornell Box Path Tracer';
  const { root } = mount(metadataPaper({ acceptStrokes: true, name: name, description: '说明文本。' }));
  act(() => trigger(root).click());
  const shaderHeader = section()!.querySelector<HTMLElement>('.layer-section-shader-header')!;
  const nameText = shaderHeader.querySelector<HTMLElement>('.layer-section-shader-title')!;
  expect(nameText.textContent).toBe(name);
  expect(nameText.title).toBe(name);
  expect(nameText.scrollWidth).toBeLessThanOrEqual(nameText.clientWidth + 1);
  expect(nameText.scrollHeight).toBeLessThanOrEqual(nameText.clientHeight + 1);
  expect(nameText.getBoundingClientRect().height).toBeGreaterThan(20);
  expect(shaderHeader.scrollWidth).toBeLessThanOrEqual(shaderHeader.clientWidth);
});
