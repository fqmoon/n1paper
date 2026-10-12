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
const definitions = [
  { name: 'n1_param_size', line: 2, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 10 },
  { name: 'n1_param_color', line: 3, type: 'color', defaultValue: '#000000FF', control: 'picker' },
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
      n1_param_color: '#000000FF',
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
function input(name: string) {
  const ariaInput = document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);
  if (ariaInput) return ariaInput;
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find((candidate) => candidate.textContent === name);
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
  expect(input('n1_param_color HEX').value).toBe('#000000FF');
  const material = paper.layers.active.getBrushMaterial();
  const setParameter = vi.spyOn(material, 'setParameter');
  enter(input('n1_param_color HEX'), '#12345680');
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(setParameter).toHaveBeenCalledWith('n1_param_color', '#12345680');
  expect(input('n1_param_color HEX').value).toBe('#12345680');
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
  enter(input('n1_param_color HEX'), '#ABCDEF80');
  expect(nextLayer.getBrushMaterial().getParameterValues().n1_param_color).toBe('#ABCDEF80');
  allowed = false;
  act(() => paper.layers.activate(paper.layers.items[0]));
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

test('remounts parameter controls when the active Material definitions change', () => {
  const { paper, root } = mount();
  const firstLayer = paper.layers.active;
  const material = firstLayer.getBrushMaterial();
  let currentDefinitions: readonly ShaderParamDefinition[] = definitions;
  vi.spyOn(material, 'getParameterDefinitions').mockImplementation(() => currentDefinitions);
  const setParameter = vi.spyOn(material, 'setParameter');
  act(() => trigger(root).click());
  enter(input('n1_param_size'), '12');
  expect(input('n1_param_size').value).toBe('12');
  expect(setParameter).not.toHaveBeenCalled();

  act(() => paper.layers.activate(paper.layers.items[1]));
  currentDefinitions = [{ name: 'n1_param_size', line: 1, type: 'i32', defaultValue: 2, control: 'slider', min: 0, max: 10 }];
  act(() => paper.layers.activate(firstLayer));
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

test('bounds a many-parameter panel to a narrow viewport with internal scrolling', async () => {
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
