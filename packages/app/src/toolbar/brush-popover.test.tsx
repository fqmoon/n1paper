// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';
import '../style.css';

import { OverlayStackProvider } from '../components/dialog/OverlayStack';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from './layer-rail';
import { BrushPopover } from './brush-popover';
import styles from './toolbar.module.css';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reactRoot: Root | undefined;

type FakePaper = LayerStripPaper & { replaceLayers(ids: string[], activeId?: string): void };
const COLOR_PARAMETER = 'n1_param_color';
const definitions = [
  { name: 'n1_param_size', line: 2, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 10 },
  { name: COLOR_PARAMETER, line: 3, type: 'color', defaultValue: '#000000FF', control: 'picker' },
] as const;

function createPaper(count = 2): FakePaper {
  let layers: LayerStripLayer[] = [];
  let active!: LayerStripLayer;
  let nextId = count + 1;
  const listeners = new Map<'contentchange' | 'viewchange', Set<() => void>>();
  const emit = (type: 'contentchange' | 'viewchange') => listeners.get(type)?.forEach((listener) => listener());
  const makeLayer = (id: string): LayerStripLayer & { material: LayerBrushMaterial } => {
    let values: Readonly<Record<string, string | number | boolean>> = Object.freeze({
      n1_param_size: id === 'layer-2' ? 7 : 2,
      [COLOR_PARAMETER]: '#000000FF',
    });
    const material: LayerBrushMaterial = {
      getParameterDefinitions: () => definitions,
      getParameterValues: () => values,
      setParameter(name, value) { values = Object.freeze({ ...values, [name]: value }); emit('contentchange'); },
    };
    return {
      id,
      material,
      get enabled() { return true; },
      setEnabled() {},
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

function ControlledBrush({ paper, canInteract = () => true, beforeMutation }: { paper: LayerStripPaper; canInteract?: () => boolean; beforeMutation?: () => void }) {
  const [open, setOpen] = useState(false);
  return <OverlayStackProvider><BrushPopover paper={paper} open={open} onOpenChange={setOpen} canInteract={canInteract} onBeforeMaterialMutation={beforeMutation}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </BrushPopover></OverlayStackProvider>;
}

function mount(paper = createPaper(), options: { canInteract?: () => boolean; beforeMutation?: () => void } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => { reactRoot = createRoot(root); reactRoot.render(<ControlledBrush paper={paper} {...options} />); });
  return { paper, root };
}
function trigger(root: HTMLElement) { return root.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!; }
function popup() { return document.querySelector<HTMLElement>('[data-slot="brush-popover"][data-open]'); }
// The UI shows only the tail after the shared n1_param_ prefix; data, ids and
// writes keep the full parameter name.
function tail(name: string) {
  return name.replace(/^n1_param_/, '');
}
function input(name: string) {
  const ariaInput = document.querySelector<HTMLInputElement>(`input[aria-label="${tail(name)}"]`);
  if (ariaInput) return ariaInput;
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find((candidate) => candidate.textContent === tail(name));
  return label ? document.querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`)! : null!;
}
function enter(inputElement: HTMLInputElement, value: string) {
  act(() => {
    inputElement.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(inputElement, value);
    inputElement.dispatchEvent(new Event('input', { bubbles: true }));
  });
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
  expect(input('n1_param_size')).not.toBeNull();
  expect(colorEntry()).not.toBeNull();
  expect(colorEntry()!.textContent).toContain(tail(COLOR_PARAMETER));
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

test('subscribes to active material changes and rejects stale targets and interaction locks', () => {
  let allowed = true;
  const { paper, root } = mount(createPaper(), { canInteract: () => allowed });
  act(() => trigger(root).click());
  const oldMaterial = paper.layers.active.getBrushMaterial();
  const staleWrite = vi.spyOn(oldMaterial, 'setParameter');
  const nextLayer = paper.layers.items[1];
  act(() => paper.layers.activate(nextLayer));
  enter(input('n1_param_size'), '4');
  expect(staleWrite).not.toHaveBeenCalled();
  openColorPanel();
  enter(input(`${COLOR_PARAMETER} HEX`), '#ABCDEF80');
  expect(nextLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#ABCDEF80');
  allowed = false;
  act(() => paper.layers.activate(paper.layers.items[0]));
  expect(colorPopover()).toBeNull();
  expect(input('n1_param_size').disabled).toBe(true);
});

test('discards an invalid focused numeric draft when switching active Layers', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());
  const oldMaterial = paper.layers.active.getBrushMaterial();
  const oldWrite = vi.spyOn(oldMaterial, 'setParameter');
  enter(input('n1_param_size'), '12');
  expect(input('n1_param_size').value).toBe('12');
  expect(oldWrite).not.toHaveBeenCalled();

  const nextLayer = paper.layers.items[1];
  act(() => paper.layers.activate(nextLayer));
  expect(input('n1_param_size').value).toBe('7');
  expect(oldWrite).not.toHaveBeenCalled();
  enter(input('n1_param_size'), '8');
  expect(nextLayer.getBrushMaterial().getParameterValues().n1_param_size).toBe(8);
});

test('remounts parameter controls and closes the nested color panel when Material definitions change', () => {
  const { paper, root } = mount();
  const material = paper.layers.active.getBrushMaterial();
  let currentDefinitions: readonly ShaderParamDefinition[] = definitions;
  vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => currentDefinitions);
  const setParameter = vi.spyOn(material, 'setParameter');
  act(() => trigger(root).click());
  enter(input('n1_param_size'), '12');
  expect(input('n1_param_size').value).toBe('12');
  expect(setParameter).not.toHaveBeenCalled();
  openColorPanel();
  expect(colorPopover()).not.toBeNull();

  currentDefinitions = [{ name: 'n1_param_size', line: 1, type: 'i32', defaultValue: 2, control: 'slider', min: 0, max: 10 }];
  act(() => { paper.layers.add(); });
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
  const changedControl = input('n1_param_size');
  expect(changedControl.type).toBe('range');
  expect(changedControl.value).toBe('2');
  expect(setParameter).not.toHaveBeenCalled();
});

test('reports material failures and clears errors when active target changes', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());
  const material = paper.layers.active.getBrushMaterial();
  vi.spyOn(material, 'setParameter').mockImplementation(() => { throw new Error('Material is no longer available'); });
  enter(input('n1_param_size'), '5');
  expect(popup()?.querySelector('[role="alert"]')?.textContent).toBe('Material is no longer available');
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(popup()?.querySelector('[role="alert"]')).toBeNull();
});

test('bounds a many-parameter panel to a narrow viewport and portals the nested color panel without clipping', async () => {
  await page.viewport(360, 640);
  const { paper, root } = mount();
  const panelDefinitions: ShaderParamDefinition[] = Array.from({ length: 24 }, (_, index) => ({
    name: `n1_param_value_${index}`,
    line: index + 1,
    type: 'f32',
    defaultValue: index,
    control: 'number',
    min: 0,
    max: 30,
  }));
  panelDefinitions.push({ name: COLOR_PARAMETER, line: 25, type: 'color', defaultValue: '#112233FF', control: 'picker' });
  const panelValues: Readonly<Record<string, ShaderParamValue>> = Object.freeze(Object.fromEntries(panelDefinitions.map((definition) => [definition.name, definition.defaultValue])));
  const material: LayerBrushMaterial = {
    getParameterDefinitions: () => panelDefinitions,
    getParameterValues: () => panelValues,
    setParameter: vi.fn(),
  };
  vi.spyOn(paper.layers.active, 'getBrushMaterial').mockReturnValue(material);
  act(() => trigger(root).click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  const viewport = popupElement.querySelector<HTMLElement>(`.${styles.shaderParamsViewport}`)!;
  const bounds = viewport.getBoundingClientRect();
  expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(360);
  expect(bounds.bottom).toBeLessThanOrEqual(640);
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
  expect(popupElement.scrollWidth).toBeLessThanOrEqual(popupElement.clientWidth + 1);

  viewport.scrollTop = viewport.scrollHeight;
  openColorPanel();
  const inner = colorPopover()!;
  expect(viewport.contains(inner)).toBe(false);
  await vi.waitFor(() => expect(inner.getBoundingClientRect().width).toBeGreaterThan(0));
  const innerBounds = inner.getBoundingClientRect();
  expect(innerBounds.left).toBeGreaterThanOrEqual(0);
  expect(innerBounds.right).toBeLessThanOrEqual(360);
  expect(innerBounds.top).toBeGreaterThanOrEqual(0);
  expect(innerBounds.bottom).toBeLessThanOrEqual(640);
});

test('keeps the empty-parameter view accessible and template/editor actions available', () => {
  const { paper, root } = mount();
  const layer = paper.layers.active;
  const emptyDefinitions: readonly ShaderParamDefinition[] = [];
  const emptyValues: Readonly<Record<string, ShaderParamValue>> = {};
  const material: LayerBrushMaterial = { getParameterDefinitions: () => emptyDefinitions, getParameterValues: () => emptyValues, setParameter: vi.fn() };
  vi.spyOn(layer, 'getBrushMaterial').mockReturnValue(material);
  const openTemplate = vi.fn();
  const openEditor = vi.fn();
  act(() => reactRoot!.render(<OverlayStackProvider><BrushPopover paper={paper} open onOpenChange={vi.fn()} canInteract={() => true} onOpenTemplateLibrary={openTemplate} onEditShader={openEditor}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </BrushPopover></OverlayStackProvider>));
  expect(popup()?.textContent).toContain('此画笔没有可调参数');
  act(() => document.querySelector<HTMLButtonElement>(`.${styles.shaderTemplateButton}`)!.click());
  expect(openTemplate).toHaveBeenCalledOnce();
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Edit WGSL"]')!.click());
  expect(openEditor).toHaveBeenCalledOnce();
});

test('removes the nested color panel when the Brush Popover is closed by its owner', () => {
  const { paper } = mount();
  const renderBrush = (open: boolean) => act(() => reactRoot!.render(<OverlayStackProvider>
    <BrushPopover paper={paper} open={open} onOpenChange={vi.fn()} canInteract={() => true}>
      <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
    </BrushPopover>
  </OverlayStackProvider>));
  renderBrush(true);
  openColorPanel();
  expect(popup()).not.toBeNull();
  expect(colorPopover()).not.toBeNull();

  renderBrush(false);
  expect(popup()).toBeNull();
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
});

test('preserves the brush panel height during exit and resets the nested color panel on immediate reopen', async () => {
  const { root } = mount();
  const brushTrigger = trigger(root);
  act(() => brushTrigger.click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  const height = popupElement.offsetHeight;

  act(() => brushTrigger.click());
  expect(popup()).toBeNull();
  expect(popupElement.isConnected).toBe(true);
  expect(popupElement.querySelector('[aria-label="编辑 color"]')).not.toBeNull();
  expect(popupElement.offsetHeight).toBe(height);
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();

  act(() => brushTrigger.click());
  expect(popup()).toBe(popupElement);
  expect(colorPopover()).toBeNull();
  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  expect(popup()!.offsetHeight).toBe(height);
});

test('inner close and Escape only close the nested panel and restore focus to its entry', async () => {
  const { root } = mount();
  act(() => trigger(root).click());
  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  closeColorPanel();
  expect(colorPopover()).toBeNull();
  expect(popup()).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(colorEntry()));

  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  const hex = input(`${COLOR_PARAMETER} HEX`);
  act(() => { hex.focus(); hex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(colorPopover()).toBeNull();
  expect(popup()).not.toBeNull();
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

test('closes the nested color panel when switching the active Layer or replacing the target', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());

  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();

  openColorPanel();
  expect(colorPopover()).not.toBeNull();
  const replacementValues = Object.freeze({ n1_param_size: 4, [COLOR_PARAMETER]: '#112233FF' });
  const replacement: LayerBrushMaterial = {
    getParameterDefinitions: () => definitions,
    getParameterValues: () => replacementValues,
    setParameter: vi.fn(),
  };
  vi.spyOn(paper.layers.active, 'getBrushMaterial').mockReturnValue(replacement);
  act(() => { paper.layers.add(); });
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
  openColorPanel();
  expect(input(`${COLOR_PARAMETER} HEX`).value).toBe('#112233FF');

  act(() => paper.replaceLayers(['loaded']));
  expect(colorPopover()).toBeNull();
  expect(anyColorPopover()).toBeNull();
  openColorPanel();
  expect(input(`${COLOR_PARAMETER} HEX`).value).toBe('#000000FF');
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
  expect(input('n1_param_size').disabled).toBe(true);
  enter(input('n1_param_size'), '4');
  expect(write).not.toHaveBeenCalled();
});

test('ends an old color drag without writing to the newly active Layer', () => {
  const { paper, root } = mount();
  const oldLayer = paper.layers.active;
  const newLayer = paper.layers.items[1];
  newLayer.getBrushMaterial().setParameter(COLOR_PARAMETER, '#ABCDEF80');
  act(() => trigger(root).click());
  openColorPanel();
  const slider = alphaSlider()!;
  const rect = slider.getBoundingClientRect();
  act(() => slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })));
  const oldValue = oldLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER];
  act(() => paper.layers.activate(newLayer));
  expect(colorPopover()).toBeNull();
  act(() => window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: rect.left, clientY: rect.top })));
  act(() => window.dispatchEvent(new MouseEvent('mouseup')));
  expect(newLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#ABCDEF80');
  expect(oldLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe(oldValue);
  openColorPanel();
  enter(input(`${COLOR_PARAMETER} HEX`), '#123456');
  expect(newLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#123456FF');
  expect(oldLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe(oldValue);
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

test('color edits finish the active stroke before writing and report Material failures', () => {
  const beforeMutation = vi.fn();
  const { paper, root } = mount(createPaper(), { beforeMutation });
  act(() => trigger(root).click());
  openColorPanel();
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter').mockImplementation(() => {
    expect(beforeMutation).toHaveBeenCalledOnce();
    throw new Error('Material is no longer available');
  });
  enter(input(`${COLOR_PARAMETER} HEX`), '#123456');
  expect(write).toHaveBeenCalledWith(COLOR_PARAMETER, '#123456FF');
  expect(popup()?.querySelector('[role="alert"]')?.textContent).toBe('Material is no longer available');
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(popup()?.querySelector('[role="alert"]')).toBeNull();
  expect(colorEntry()).not.toBeNull();
});

test('a target change during beforeMutation blocks the stale color write', () => {
  const paper = createPaper();
  const oldMaterial = paper.layers.active.getBrushMaterial();
  const oldWrite = vi.spyOn(oldMaterial, 'setParameter');
  const nextLayer = paper.layers.items[1];
  const { root } = mount(paper, { beforeMutation: () => { paper.layers.activate(nextLayer); } });
  act(() => trigger(root).click());
  openColorPanel();
  enter(input(`${COLOR_PARAMETER} HEX`), '#123456');
  expect(oldWrite).not.toHaveBeenCalled();
  expect(nextLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#000000FF');
});

test('widens the brush parameter panel to 22rem without horizontal overflow', async () => {
  await page.viewport(800, 896);
  const { root } = mount();
  act(() => trigger(root).click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  // Assert on the rendered popup size rather than a specific CSS class name.
  const width = popupElement.getBoundingClientRect().width;
  expect(width).toBeGreaterThan(15 * 16);
  expect(Math.abs(width - 22 * 16)).toBeLessThanOrEqual(1);
  const viewport = popupElement.querySelector<HTMLElement>(`.${styles.shaderParamsViewport}`)!;
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
  expect(popupElement.scrollWidth).toBeLessThanOrEqual(popupElement.clientWidth + 1);
});

test('truncates long parameter names and keeps each numeric row on a single line inside the narrow brush panel', async () => {
  await page.viewport(360, 640);
  const { paper, root } = mount();
  const longName = 'n1_param_ink_width_px_that_is_far_too_long_to_fit_inside_the_brush_panel';
  const longDefinitions: readonly ShaderParamDefinition[] = [
    { name: longName, line: 1, type: 'f32', defaultValue: 1.25, control: 'number' },
  ];
  const longValues: Readonly<Record<string, ShaderParamValue>> = Object.freeze({ [longName]: 1.25 });
  const material: LayerBrushMaterial = {
    getParameterDefinitions: () => longDefinitions,
    getParameterValues: () => longValues,
    setParameter: vi.fn(),
  };
  vi.spyOn(paper.layers.active, 'getBrushMaterial').mockReturnValue(material);
  act(() => trigger(root).click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  const label = [...popupElement.querySelectorAll<HTMLLabelElement>('label')].find((candidate) => candidate.textContent === tail(longName))!;
  await vi.waitFor(() => {
    expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  });
  const labelStyle = getComputedStyle(label);
  expect(label.getAttribute('title')).toBe(tail(longName));
  expect(labelStyle.textOverflow).toBe('ellipsis');
  expect(labelStyle.overflow).not.toBe('visible');

  const numericInput = input(longName)!;
  const output = numericInput.parentElement!.querySelector('output')!;
  expect(getComputedStyle(output).whiteSpace).toBe('nowrap');
  const labelRect = label.getBoundingClientRect();
  const outputRect = output.getBoundingClientRect();
  expect(Math.abs(labelRect.top - outputRect.top)).toBeLessThan(labelRect.height);
  expect(numericInput.parentElement!.getBoundingClientRect().right).toBeLessThanOrEqual(popupElement.getBoundingClientRect().right + 1);
});
