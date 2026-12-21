// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';

import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import {
  ShaderEditorParameters,
  type ShaderEditorParameterMaterial,
  type ShaderEditorParameterPaper,
} from './shader-editor-parameters';
import { ShaderEditorSession } from './shader-editor-session';
import type { ShaderTarget } from './contracts';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

const SOURCE = '@fragment fn fragment_main() {}';
const RADIUS = 'n1_param_radius';
const ENABLED = 'n1_param_enabled';

const DEFAULT_DEFINITIONS: readonly ShaderParamDefinition[] = [
  { name: RADIUS, line: 1, type: 'f32', defaultValue: 2, control: 'number', min: 0, max: 10 },
  { name: ENABLED, line: 2, type: 'bool', defaultValue: false, control: 'switch' },
];

type PaperEventType = 'contentchange' | 'viewchange';

interface MaterialState {
  definitions: readonly ShaderParamDefinition[];
  values: Readonly<Record<string, ShaderParamValue>>;
  failure: unknown;
}

interface FakeLayer {
  readonly id: string;
  readonly state: MaterialState;
  getBrushMaterial(): ShaderEditorParameterMaterial;
}

/** The Paper surface the parameters panel reads: fixed Layer identity plus content/view events. */
interface FakePaper {
  readonly layers: {
    readonly items: readonly FakeLayer[];
    readonly active: FakeLayer;
    activate(layer: FakeLayer): void;
  };
  addEventListener(type: PaperEventType, listener: () => void): void;
  removeEventListener(type: PaperEventType, listener: () => void): void;
  emit(type: PaperEventType): void;
}

function createPaper() {
  const listeners = new Map<PaperEventType, Set<() => void>>();
  const emit = (type: PaperEventType) => { for (const listener of [...(listeners.get(type) ?? [])]) listener(); };
  const buildLayer = (id: string, values: Record<string, ShaderParamValue>): FakeLayer => {
    // Definitions and values keep stable identities until an explicit change, matching the SDK.
    const state: MaterialState = { definitions: DEFAULT_DEFINITIONS, values: Object.freeze({ ...values }), failure: null };
    const material: ShaderEditorParameterMaterial = {
      getParameterDefinitions: () => state.definitions,
      getParameterValues: () => state.values,
      setParameter(name, value) {
        if (state.failure) throw state.failure;
        state.values = Object.freeze({ ...state.values, [name]: value });
        emit('contentchange');
      },
    };
    return { id, state, getBrushMaterial: () => material };
  };
  const layers = [
    buildLayer('layer-1', { [RADIUS]: 2, [ENABLED]: false }),
    buildLayer('layer-2', { [RADIUS]: 7, [ENABLED]: true }),
  ];
  let active = layers[0];
  const paper: FakePaper = {
    layers: {
      get items() { return layers; },
      get active() { return active; },
      activate(layer) { if (layer === active) return; active = layer; emit('viewchange'); },
    },
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    emit,
  };
  return { paper, layers };
}

type EditorProps = ComponentProps<typeof ShaderEditorParameters>;

function mount(overrides: Partial<EditorProps> = {}) {
  const { paper, layers } = createPaper();
  const session = new ShaderEditorSession({});
  const target: ShaderTarget = { paperId: 'paper-1', layerId: 'layer-1' };
  session.open(target, SOURCE);
  const props: EditorProps = {
    session,
    target,
    paper: paper as unknown as ShaderEditorParameterPaper,
    material: layers[0].getBrushMaterial(),
    disabled: false,
    active: true,
    canInteract: () => true,
    ...overrides,
  };
  const container = document.createElement('div');
  document.body.append(container);
  act(() => { root = createRoot(container); root.render(<ShaderEditorParameters {...props} />); });
  return {
    paper, layers, session, target, container,
    render: (next: Partial<EditorProps>) => act(() => root!.render(<ShaderEditorParameters {...props} {...next} />)),
  };
}

function tail(name: string) {
  return name.replace(/^n1_param_/, '');
}
function labelFor(container: HTMLElement, name: string) {
  return [...container.querySelectorAll<HTMLElement>('span[id$="-label"]')].find((candidate) => candidate.textContent === tail(name)) ?? null;
}
function slider(container: HTMLElement, name: string) {
  return labelFor(container, name)
    ? container.querySelector<HTMLButtonElement>(`button[role="slider"][aria-label="${tail(name)}"]`)
    : null;
}
function switchControl(container: HTMLElement, name: string) {
  const label = labelFor(container, name);
  return label ? container.querySelector<HTMLInputElement>(`[aria-labelledby~="${CSS.escape(label.id)}"]`) : null;
}
function doubleClick(element: HTMLElement) {
  act(() => element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
}
function typeInto(input: HTMLInputElement, value: string) {
  act(() => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function pressEnter(element: HTMLElement) {
  act(() => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
}
/** Open the in-place numeric editor and confirm a typed value, as a user would. */
function commitNumeric(container: HTMLElement, name: string, value: string) {
  const control = slider(container, name)!;
  doubleClick(control);
  const editor = container.querySelector<HTMLInputElement>(`#${CSS.escape(control.id)}`)!;
  typeInto(editor, value);
  pressEnter(editor);
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('keeps the fixed target parameters when another layer becomes active', () => {
  const { paper, layers, container } = mount();
  const node = slider(container, RADIUS)!;
  expect(node.textContent).toBe('2');

  act(() => paper.layers.activate(layers[1]));
  expect(paper.layers.active).toBe(layers[1]);
  // The panel belongs to the session target, not to the active Layer.
  expect(slider(container, RADIUS)!.textContent).toBe('2');
  expect(slider(container, RADIUS)).toBe(node);

  act(() => {
    layers[1].state.values = Object.freeze({ ...layers[1].state.values, [RADIUS]: 9 });
    paper.emit('contentchange');
  });
  expect(slider(container, RADIUS)!.textContent).toBe('2');
});

test('reads help from the applied Material and closes it when the editor becomes inactive', async () => {
  const { paper, layers, session, container, render } = mount();
  const description = '半径以像素为单位，范围 0–10。';
  act(() => {
    layers[0].state.definitions = [{ ...DEFAULT_DEFINITIONS[0], description: description }];
    paper.emit('contentchange');
    session.changeDraft('尚未应用的 Shader 草稿');
  });
  const control = container.querySelector<HTMLElement>('[role="slider"]')!;
  expect(document.getElementById(control.getAttribute('aria-describedby')!)?.textContent).toBe(description);
  const help = container.querySelector<HTMLButtonElement>('[aria-label="radius说明"]')!;
  const setParameter = vi.spyOn(layers[0].getBrushMaterial(), 'setParameter');
  act(() => help.click());
  await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent).toBe(description));
  expect(setParameter).not.toHaveBeenCalled();
  render({ active: false });
  expect(document.querySelector('[data-slot="help-popover"]')).toBeNull();
  expect(container.querySelector<HTMLButtonElement>('[aria-label="radius说明"]')!.disabled).toBe(true);
});

test('writes numeric and bool parameters and follows external contentchange', () => {
  const { paper, layers, container } = mount();
  const state = layers[0].state;

  commitNumeric(container, RADIUS, '4');
  expect(state.values[RADIUS]).toBe(4);
  expect(slider(container, RADIUS)!.textContent).toBe('4');

  act(() => switchControl(container, ENABLED)!.click());
  expect(state.values[ENABLED]).toBe(true);
  expect(switchControl(container, ENABLED)!.checked).toBe(true);

  // Another writer (e.g. a template) replaces the value set and emits contentchange.
  const node = slider(container, RADIUS)!;
  act(() => {
    state.values = Object.freeze({ ...state.values, [RADIUS]: 6.5 });
    paper.emit('contentchange');
  });
  expect(slider(container, RADIUS)!.textContent).toBe('6.50');
  expect(slider(container, RADIUS)).toBe(node);
});

test('does not replace declarations on a session draft change but refreshes them on a material declaration change', () => {
  const { paper, layers, session, container } = mount();
  const node = slider(container, RADIUS)!;
  doubleClick(node);
  const editor = container.querySelector<HTMLInputElement>(`#${CSS.escape(node.id)}`)!;
  expect(editor.tagName).toBe('INPUT');

  // A WGSL draft lives in the session, so it must not remount the Material parameter controls.
  act(() => session.changeDraft('@fragment fn fragment_main() { return; }'));
  expect(container.querySelector<HTMLInputElement>(`#${CSS.escape(node.id)}`)).toBe(editor);

  // The committed Material replaces its declaration set; contentchange refreshes the controls.
  act(() => {
    layers[0].state.definitions = [
      { name: RADIUS, line: 1, type: 'i32', defaultValue: 3, control: 'number', min: 0, max: 10 },
    ];
    layers[0].state.values = Object.freeze({ [RADIUS]: 3 });
    paper.emit('contentchange');
  });
  expect(container.querySelector('input[type="text"]')).toBeNull();
  const refreshed = slider(container, RADIUS)!;
  expect(refreshed).not.toBe(node);
  expect(refreshed.textContent).toBe('3');
  expect(switchControl(container, ENABLED)).toBeNull();
});

const unavailableCases: Array<{ name: string; overrides: Partial<EditorProps> }> = [
  { name: 'disabled', overrides: { disabled: true } },
  { name: 'inactive', overrides: { active: false } },
  { name: 'interaction-locked', overrides: { canInteract: () => false } },
];

test.each(unavailableCases)('blocks writes while $name', ({ overrides }) => {
  const { container, layers } = mount(overrides);
  const radius = slider(container, RADIUS)!;
  const enabled = switchControl(container, ENABLED)!;
  expect(radius.disabled).toBe(true);
  expect(enabled.disabled).toBe(true);

  act(() => {
    radius.click();
    enabled.click();
    radius.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    radius.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  });
  expect(container.querySelector('input[type="text"]')).toBeNull();
  expect(layers[0].state.values).toEqual({ [RADIUS]: 2, [ENABLED]: false });
});

test('shows the unavailable state after the session target is discarded and rejects stale interactions', () => {
  const { container, layers, session } = mount();
  const node = slider(container, RADIUS)!;

  act(() => session.discard());
  expect(container.querySelector('[role="status"]')!.textContent).toContain('当前图层的参数不可用');
  expect(container.querySelector('button[role="slider"]')).toBeNull();

  act(() => {
    node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    node.click();
  });
  expect(layers[0].state.values).toEqual({ [RADIUS]: 2, [ENABLED]: false });
});

test('does not write when onBeforeMutation invalidates the fixed target', () => {
  const harness = mount();
  const beforeMutation = vi.fn(() => harness.session.discard());
  harness.render({ onBeforeMutation: beforeMutation });

  commitNumeric(harness.container, RADIUS, '4');
  expect(beforeMutation).toHaveBeenCalledOnce();
  expect(harness.layers[0].state.values[RADIUS]).toBe(2);
  expect(harness.container.querySelector('[role="alert"]')).toBeNull();
  expect(harness.container.querySelector('[role="status"]')!.textContent).toContain('当前图层的参数不可用');
});

test('surfaces material write failures and clears them after a successful retry', () => {
  const { container, layers } = mount();
  layers[0].state.failure = new Error('Material is no longer available');
  commitNumeric(container, RADIUS, '4');
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('参数修改失败：Material is no longer available');
  expect(layers[0].state.values[RADIUS]).toBe(2);

  layers[0].state.failure = null;
  commitNumeric(container, RADIUS, '5');
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(layers[0].state.values[RADIUS]).toBe(5);
});
