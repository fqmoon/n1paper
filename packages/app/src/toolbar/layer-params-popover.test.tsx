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
import { LayerParamsPopover } from './layer-params-popover';
import styles from './toolbar.module.css';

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

function ControlledLayerParams({ paper, canInteract = () => true, beforeMutation }: { paper: LayerStripPaper; canInteract?: () => boolean; beforeMutation?: () => void }) {
  const [open, setOpen] = useState(false);
  return <OverlayStackProvider><LayerParamsPopover paper={paper} open={open} onOpenChange={setOpen} canInteract={canInteract} onBeforeMaterialMutation={beforeMutation}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </LayerParamsPopover></OverlayStackProvider>;
}

function mount(paper = createPaper(), options: { canInteract?: () => boolean; beforeMutation?: () => void } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  act(() => { reactRoot = createRoot(root); reactRoot.render(<ControlledLayerParams paper={paper} {...options} />); });
  return { paper, root };
}
function trigger(root: HTMLElement) { return root.querySelector<HTMLButtonElement>('[aria-label="画笔"]')!; }
function popup() { return document.querySelector<HTMLElement>('[data-slot="layer-params-popover"][data-open]'); }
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

// Slider parameters are a button role=slider linked to the row label.
function slider(name: string) {
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find((candidate) => candidate.textContent === tail(name));
  return label?.parentElement?.querySelector<HTMLButtonElement>('button[role="slider"]') ?? null;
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
  expect(input('n1_param_size')).not.toBeNull();
  expect(colorEntry()).not.toBeNull();
  expect(colorEntry()!.textContent).toBe('');
  expect(colorEntry()!.labels?.[0].textContent).toBe(tail(COLOR_PARAMETER));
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
  // The panel remounts for the new Layer; a typed edit writes only through the new Material.
  const editor = numericEditor('n1_param_size');
  enter(editor, '4');
  pressKey(editor, 'Enter');
  expect(staleWrite).not.toHaveBeenCalled();
  expect(nextLayer.getBrushMaterial().getParameterValues().n1_param_size).toBe(4);
  openColorPanel();
  enter(input(`${COLOR_PARAMETER} HEX`), '#ABCDEF80');
  expect(nextLayer.getBrushMaterial().getParameterValues()[COLOR_PARAMETER]).toBe('#ABCDEF80');
  allowed = false;
  act(() => paper.layers.activate(paper.layers.items[0]));
  expect(colorPopover()).toBeNull();
  expect(slider('n1_param_size')!.disabled).toBe(true);
});

test('discards an invalid focused numeric draft when switching active Layers', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());
  const oldMaterial = paper.layers.active.getBrushMaterial();
  const oldWrite = vi.spyOn(oldMaterial, 'setParameter');
  const editor = numericEditor('n1_param_size');
  enter(editor, '12');
  expect(editor.value).toBe('12');
  expect(oldWrite).not.toHaveBeenCalled();

  const nextLayer = paper.layers.items[1];
  act(() => paper.layers.activate(nextLayer));
  // The remounted control shows the new Layer's value and the invalid draft is gone.
  expect(slider('n1_param_size')!.textContent).toBe('7');
  expect(oldWrite).not.toHaveBeenCalled();
  const nextEditor = numericEditor('n1_param_size');
  enter(nextEditor, '8');
  pressKey(nextEditor, 'Enter');
  expect(nextLayer.getBrushMaterial().getParameterValues().n1_param_size).toBe(8);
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

test('reports material failures and clears errors when active target changes', () => {
  const { paper, root } = mount();
  act(() => trigger(root).click());
  const material = paper.layers.active.getBrushMaterial();
  vi.spyOn(material, 'setParameter').mockImplementation(() => { throw new Error('Material is no longer available'); });
  const editor = numericEditor('n1_param_size');
  enter(editor, '5');
  pressKey(editor, 'Enter');
  expect(popup()?.querySelector('[role="alert"]')?.textContent).toBe('Material is no longer available');
  act(() => paper.layers.activate(paper.layers.items[1]));
  expect(popup()?.querySelector('[role="alert"]')).toBeNull();
});

test.each([320, 360, 1024])('sizes and aligns mixed controls inside the real parameter popover at %spx viewport width', async (width) => {
  await page.viewport(width, 640);
  const mixed: readonly ShaderParamDefinition[] = [
    { name: 'n1_param_number_value_with_a_long_label', line: 1, type: 'f32', defaultValue: 1.5, control: 'number', min: 0, max: 3 },
    { name: 'n1_param_slider_value_with_a_long_label', line: 2, type: 'i32', defaultValue: 2, control: 'number', min: 0, max: 5 },
    { name: 'n1_param_switch_on_with_a_long_label', line: 3, type: 'bool', defaultValue: true, control: 'switch' },
    { name: 'n1_param_switch_off_with_a_long_label', line: 4, type: 'bool', defaultValue: false, control: 'switch' },
    { name: 'n1_param_color_value_with_a_long_label', line: 5, type: 'color', defaultValue: '#123456FF', control: 'color_picker' },
  ];
  const { root } = mount(createPaper(1, {
    definitions: mixed,
    initialValues: () => Object.fromEntries(mixed.map((definition) => [definition.name, definition.defaultValue])),
  }));
  act(() => trigger(root).click());
  const popupElement = popup()!;
  // Wait for the opening transform to finish before measuring physical widths.
  await vi.waitFor(() => expect(getComputedStyle(popupElement).opacity).toBe('1'));
  const viewport = popupElement.querySelector<HTMLElement>(`.${styles.shaderParamsViewport}`)!;
  const panel = viewport.querySelector<HTMLElement>('[role="group"][aria-label="Shader 参数"]')!;
  const panelBounds = panel.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  expect(popupElement.getBoundingClientRect().width).toBeCloseTo(15 * rem);
  // The real popover's padding leaves less than 16rem for the two columns.
  // Every numeric control keeps the same 6rem cap; sliders and numbers are one control now.
  expect(panelBounds.width).toBeGreaterThan(12 * rem);
  expect(panelBounds.width).toBeLessThan(16 * rem);
  expect(input(mixed[0].name).getBoundingClientRect().width).toBeCloseTo(6 * rem, 1);
  expect(slider(mixed[1].name)!.getBoundingClientRect().width).toBeCloseTo(6 * rem);
  for (const definition of mixed.filter((definition) => definition.type === 'bool')) {
    const control = input(definition.name);
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.getBoundingClientRect().width).toBeCloseTo(2.5 * rem);
  }
  expect(colorEntry(mixed[4].name)!.getBoundingClientRect().width).toBeCloseTo(2 * rem);

  expect(panel.children).toHaveLength(mixed.length);
  for (const row of Array.from(panel.children) as HTMLElement[]) {
    const label = row.firstElementChild as HTMLElement;
    const control = row.lastElementChild as HTMLElement;
    const labelStyle = getComputedStyle(label);
    expect(labelStyle.whiteSpace).toBe('nowrap');
    expect(labelStyle.textOverflow).toBe('ellipsis');
    expect(labelStyle.overflow).toBe('hidden');
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(control.getBoundingClientRect().left + 1);
    expect(control.getBoundingClientRect().right).toBeCloseTo(panelBounds.right, 1);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  }
  for (const element of [panel, viewport, popupElement]) {
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
  }
  const popupBounds = popupElement.getBoundingClientRect();
  expect(popupBounds.left).toBeGreaterThanOrEqual(0);
  expect(popupBounds.right).toBeLessThanOrEqual(width);
});

test.each([320, 640])('keeps only parameters scrollable with a fixed header and error at 360 × %spx, and portals colors without clipping', async (height) => {
  await page.viewport(360, height);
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
  panelDefinitions.push({ name: COLOR_PARAMETER, line: 25, type: 'color', defaultValue: '#112233FF', control: 'color_picker' });
  const panelValues: Readonly<Record<string, ShaderParamValue>> = Object.freeze(Object.fromEntries(panelDefinitions.map((definition) => [definition.name, definition.defaultValue])));
  const material: LayerBrushMaterial = {
    getParameterDefinitions: () => panelDefinitions,
    getParameterValues: () => panelValues,
    setParameter: vi.fn(() => { throw new Error(`Material write failed: ${'unavailable_target_'.repeat(12)}`); }),
  };
  vi.spyOn(paper.layers.active, 'getBrushMaterial').mockReturnValue(material);
  act(() => trigger(root).click());
  const popupElement = popup()!;
  const editor = numericEditor('n1_param_value_0');
  enter(editor, '1');
  pressKey(editor, 'Enter');
  await vi.waitFor(() => expect(getComputedStyle(popupElement).opacity).toBe('1'));
  const viewport = popupElement.querySelector<HTMLElement>(`.${styles.shaderParamsViewport}`)!;
  const header = popupElement.querySelector<HTMLElement>(`.${styles.layerParamsHeader}`)!;
  const divider = popupElement.querySelector<HTMLElement>(`.${styles.layerPopoverDivider}`)!;
  const title = popupElement.querySelector<HTMLElement>(`.${styles.layerParamsTitle}`)!;
  const actions = popupElement.querySelector<HTMLElement>(`.${styles.layerParamsActions}`)!;
  const templateButton = actions.querySelector<HTMLButtonElement>('[aria-label="打开模板库"]')!;
  const editorButton = actions.querySelector<HTMLButtonElement>('[aria-label="打开 Shader Editor"]')!;
  expect(title.textContent).toBe('渲染效果');
  expect(popupElement.getAttribute('aria-label')).toBe('渲染效果');
  expect(templateButton.textContent).toBe('模板库');
  expect(editorButton.textContent).toBe('');
  const templateBounds = templateButton.getBoundingClientRect();
  const editorBounds = editorButton.getBoundingClientRect();
  expect(templateBounds.height).toBe(44);
  expect(editorBounds.height).toBe(44);
  expect(editorBounds.width).toBe(44);
  expect(templateBounds.width).toBeGreaterThan(editorBounds.width);
  expect(templateBounds.right).toBeLessThan(editorBounds.left);
  expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(divider.getBoundingClientRect().top);
  expect(divider.getBoundingClientRect().bottom).toBeLessThanOrEqual(templateBounds.top);
  expect(editorBounds.bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().top);
  expect(getComputedStyle(templateButton).backgroundColor).toBe(getComputedStyle(editorButton).backgroundColor);
  expect(getComputedStyle(templateButton).border).toBe(getComputedStyle(editorButton).border);
  expect(getComputedStyle(templateButton, '::after').content).toBe('none');
  const error = popupElement.querySelector<HTMLElement>('[role="alert"]')!;
  expect(error.textContent).toContain('Material write failed');
  expect(viewport.contains(header)).toBe(false);
  expect(viewport.contains(actions)).toBe(false);
  expect(viewport.contains(error)).toBe(false);
  expect(getComputedStyle(popupElement).overflowY).toBe('hidden');
  expect(popupElement.scrollHeight).toBeLessThanOrEqual(popupElement.clientHeight + 1);
  const popupBounds = popupElement.getBoundingClientRect();
  expect(popupBounds.top).toBeGreaterThanOrEqual(0);
  expect(popupBounds.bottom).toBeLessThanOrEqual(height);
  const bounds = viewport.getBoundingClientRect();
  expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(360);
  expect(bounds.bottom).toBeLessThanOrEqual(height);
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
  expect(popupElement.scrollWidth).toBeLessThanOrEqual(popupElement.clientWidth + 1);

  const headerTop = header.getBoundingClientRect().top;
  const dividerTop = divider.getBoundingClientRect().top;
  const titleTop = title.getBoundingClientRect().top;
  const actionsTop = actions.getBoundingClientRect().top;
  const errorTop = error.getBoundingClientRect().top;
  viewport.scrollTop = viewport.scrollHeight;
  expect(viewport.scrollTop).toBeGreaterThan(0);
  expect(header.getBoundingClientRect().top).toBe(headerTop);
  expect(divider.getBoundingClientRect().top).toBe(dividerTop);
  expect(title.getBoundingClientRect().top).toBe(titleTop);
  expect(actions.getBoundingClientRect().top).toBe(actionsTop);
  expect(error.getBoundingClientRect().top).toBe(errorTop);
  openColorPanel();
  const inner = colorPopover()!;
  expect(viewport.contains(inner)).toBe(false);
  await vi.waitFor(() => expect(inner.getBoundingClientRect().width).toBeGreaterThan(0));
  const innerBounds = inner.getBoundingClientRect();
  expect(innerBounds.left).toBeGreaterThanOrEqual(0);
  expect(innerBounds.right).toBeLessThanOrEqual(360);
  expect(innerBounds.top).toBeGreaterThanOrEqual(0);
  expect(innerBounds.bottom).toBeLessThanOrEqual(height);
});

test.each([{ definitions: [] }, { definitions: [null, { name: 'not_custom' }] }])('keeps an empty or malformed parameter view accessible and template/editor actions available: %j', ({ definitions: rawDefinitions }) => {
  const { paper, root } = mount();
  const layer = paper.layers.active;
  const emptyDefinitions = rawDefinitions as unknown as readonly ShaderParamDefinition[];
  const emptyValues: Readonly<Record<string, ShaderParamValue>> = {};
  const material: LayerBrushMaterial = { getParameterDefinitions: () => emptyDefinitions, getParameterValues: () => emptyValues, setParameter: vi.fn() };
  vi.spyOn(layer, 'getBrushMaterial').mockReturnValue(material);
  const openTemplate = vi.fn();
  const openEditor = vi.fn();
  act(() => reactRoot!.render(<OverlayStackProvider><LayerParamsPopover paper={paper} open onOpenChange={vi.fn()} canInteract={() => true} onOpenTemplateLibrary={openTemplate} onEditShader={openEditor}>
    <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
  </LayerParamsPopover></OverlayStackProvider>));
  expect(popup()?.textContent).toContain('此 Shader 没有可调参数');
  act(() => popup()!.querySelector<HTMLButtonElement>('[aria-label="打开模板库"]')!.click());
  expect(openTemplate).toHaveBeenCalledOnce();
  act(() => popup()!.querySelector<HTMLButtonElement>('[aria-label="打开 Shader Editor"]')!.click());
  expect(openEditor).toHaveBeenCalledOnce();
});

test('removes the nested color panel when the Layer Params Popover is closed by its owner', () => {
  const { paper } = mount();
  const renderPanel = (open: boolean) => act(() => reactRoot!.render(<OverlayStackProvider>
    <LayerParamsPopover paper={paper} open={open} onOpenChange={vi.fn()} canInteract={() => true}>
      <PopoverPrimitive.Trigger aria-label="画笔">画笔</PopoverPrimitive.Trigger>
    </LayerParamsPopover>
  </OverlayStackProvider>));
  renderPanel(true);
  openColorPanel();
  expect(popup()).not.toBeNull();
  expect(colorPopover()).not.toBeNull();

  renderPanel(false);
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
  expect(slider('n1_param_size')!.disabled).toBe(true);
  const lockedControl = slider('n1_param_size')!;
  pressKey(lockedControl, 'ArrowRight');
  act(() => lockedControl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  expect(slider('n1_param_size')).toBe(lockedControl);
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

test('keeps the brush parameter panel at 15rem without horizontal overflow', async () => {
  await page.viewport(800, 896);
  const { root } = mount();
  act(() => trigger(root).click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  await vi.waitFor(() => expect(getComputedStyle(popupElement).opacity).toBe('1'));
  // Assert on the rendered popup size rather than a specific CSS class name.
  const width = popupElement.getBoundingClientRect().width;
  expect(Math.abs(width - 15 * 16)).toBeLessThanOrEqual(1);
  const viewport = popupElement.querySelector<HTMLElement>(`.${styles.shaderParamsViewport}`)!;
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
  expect(popupElement.scrollWidth).toBeLessThanOrEqual(popupElement.clientWidth + 1);
});

test('truncates long parameter names and keeps each numeric row on a single line inside the narrow brush panel', async () => {
  await page.viewport(360, 640);
  const { paper, root } = mount();
  const longName = 'n1_param_ink_width_px_that_is_far_too_long_to_fit_inside_the_brush_panel';
  const longDefinitions: readonly ShaderParamDefinition[] = [
    { name: longName, line: 1, type: 'f32', defaultValue: 1.25, control: 'number', min: 0, max: 5 },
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
  expect(numericInput.parentElement!.querySelector('output')).toBeNull();
  const labelRect = label.getBoundingClientRect();
  const controlRect = numericInput.getBoundingClientRect();
  expect(Math.abs((labelRect.top + labelRect.height / 2) - (controlRect.top + controlRect.height / 2))).toBeLessThan(1);
  expect(numericInput.parentElement!.getBoundingClientRect().right).toBeLessThanOrEqual(popupElement.getBoundingClientRect().right + 1);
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

test('ends a slider drag when the active Layer changes and never writes through the old control', () => {
  const paper = createPaper(2, sliderLayout());
  const first = paper.layers.active;
  const second = paper.layers.items[1];
  const firstWrite = vi.spyOn(first.getBrushMaterial(), 'setParameter');
  const secondWrite = vi.spyOn(second.getBrushMaterial(), 'setParameter');
  const { root } = mount(paper);
  act(() => trigger(root).click());
  const oldControl = slider(FLOW_PARAMETER)!;
  const oldRect = oldControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(oldControl, oldRect.left);
    moveSlider(oldControl, oldRect.left + 20);
  });
  expect(firstWrite).toHaveBeenCalledOnce();

  act(() => paper.layers.activate(second));
  const newControl = slider(FLOW_PARAMETER)!;
  expect(newControl).not.toBe(oldControl);
  act(() => moveSlider(oldControl, oldRect.left + 40));
  expect(firstWrite).toHaveBeenCalledOnce();
  expect(secondWrite).not.toHaveBeenCalled();

  const newRect = newControl.getBoundingClientRect();
  act(() => {
    startSliderDrag(newControl, newRect.left);
    moveSlider(newControl, newRect.left + 20);
    endSlider(newControl);
  });
  expect(secondWrite).toHaveBeenCalledOnce();
  expect(firstWrite).toHaveBeenCalledOnce();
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

test('a target change inside beforeMutation blocks the stale slider write', () => {
  const paper = createPaper(2, sliderLayout());
  const oldWrite = vi.spyOn(paper.layers.active.getBrushMaterial(), 'setParameter');
  const nextLayer = paper.layers.items[1];
  const { root } = mount(paper, { beforeMutation: () => { paper.layers.activate(nextLayer); } });
  act(() => trigger(root).click());
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
    endSlider(control);
  });
  expect(oldWrite).not.toHaveBeenCalled();
  expect(nextLayer.getBrushMaterial().getParameterValues()[FLOW_PARAMETER]).toBe(0.8);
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

test('closing the popover ends a slider drag and an immediate reopen never resumes it', async () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  const brush = trigger(root);
  act(() => brush.click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));
  const control = slider(FLOW_PARAMETER)!;
  const rect = control.getBoundingClientRect();
  act(() => {
    startSliderDrag(control, rect.left);
    moveSlider(control, rect.left + 20);
  });
  expect(write).toHaveBeenCalledOnce();

  act(() => brush.click());
  expect(popup()).toBeNull();
  expect(popupElement.isConnected).toBe(true);
  // The exit animation keeps the control mounted; moves must read null and stop.
  act(() => moveSlider(control, rect.left + 40));
  expect(write).toHaveBeenCalledOnce();

  act(() => brush.click());
  expect(popup()).toBe(popupElement);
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

test('a failing slider write reports in the existing popover error region', () => {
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
  expect(popup()?.querySelector('[role="alert"]')?.textContent).toBe('Material is no longer available');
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

  act(() => { reactRoot!.render(<ControlledLayerParams paper={paperB} />); });
  const newControl = slider(FLOW_PARAMETER)!;
  expect(newControl).not.toBe(oldControl);
  // Only the popover props changed; the old paper stays active and usable.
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
  act(() => { reactRoot!.render(<ControlledLayerParams paper={paperA} />); });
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

test('a slider edit cancels on Escape without closing the popover and is discarded when the popover closes', async () => {
  const paper = createPaper(1, sliderLayout());
  const material = paper.layers.active.getBrushMaterial();
  const write = vi.spyOn(material, 'setParameter');
  const { root } = mount(paper);
  const brush = trigger(root);
  act(() => brush.click());
  const popupElement = popup()!;
  await vi.waitFor(() => expect(popupElement.getBoundingClientRect().width).toBeGreaterThan(0));

  // The editor replaces the whole slider button while keeping the accessible name and id.
  const control = slider(FLOW_PARAMETER)!;
  act(() => control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  const editor = input(FLOW_PARAMETER)!;
  expect(editor.tagName).toBe('INPUT');
  expect(editor.type).toBe('text');
  expect(editor.getAttribute('aria-label')).toBe(tail(FLOW_PARAMETER));
  expect(editor.id).toBe(control.id);
  expect(slider(FLOW_PARAMETER)).toBeNull();

  // Escape cancels the valid draft without bubbling out to dismiss the outer popover.
  enter(editor, '0.75');
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => editor.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(input(FLOW_PARAMETER).tagName).toBe('BUTTON');
  expect(popup()).toBe(popupElement);
  expect(write).not.toHaveBeenCalled();

  // Closing the popover abandons the open draft instead of committing it.
  act(() => slider(FLOW_PARAMETER)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  enter(input(FLOW_PARAMETER), '0.75');
  act(() => brush.click());
  expect(popup()).toBeNull();
  expect(write).not.toHaveBeenCalled();

  // Reopening starts a fresh control, and a valid edit still commits exactly once.
  act(() => brush.click());
  expect(popup()).not.toBeNull();
  expect(input(FLOW_PARAMETER).tagName).toBe('BUTTON');
  act(() => slider(FLOW_PARAMETER)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
  enter(input(FLOW_PARAMETER), '0.75');
  const commit = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  act(() => input(FLOW_PARAMETER).dispatchEvent(commit));
  expect(write).toHaveBeenCalledExactlyOnceWith(FLOW_PARAMETER, 0.75);
  expect(material.getParameterValues()[FLOW_PARAMETER]).toBe(0.75);
});
