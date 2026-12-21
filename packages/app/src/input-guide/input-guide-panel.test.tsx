// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { page } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import type { PrimaryPanModifier } from '@/input/canvas-input';
import { initLocale, t } from '@/i18n/i18n';
import { settingLabel } from '@/settings/setting-labels';
import { SettingsDialog } from '@/settings/settings-dialog';

import { guideIntents, tokenText } from './input-guide-catalog';
import { InputGuidePanel, type InputGuidePanelProps } from './input-guide-panel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(overrides: Partial<Omit<InputGuidePanelProps, 'open' | 'onOpenChange'>> = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  const onOpenChange = vi.fn();

  function Harness() {
    const [open, setOpen] = useState(true);
    return <OverlayStackProvider>
      <InputGuidePanel
        open={open}
        primary="ctrl"
        onOpenChange={(next) => { onOpenChange(next); setOpen(next); }}
        {...overrides}
      />
    </OverlayStackProvider>;
  }

  act(() => root.render(<Harness />));
  // Found by role, not by its name: the panel's name follows the interface language,
  // and this helper is used in both.
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const body = () => dialog()?.querySelector<HTMLElement>('[role="region"]') ?? null;
  return {
    onOpenChange,
    dialog,
    body,
    destroy: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The trigger tokens of one input, as the reader sees them: "Ctrl + Z". */
function keyText(input: Element) {
  return Array.from(input.querySelectorAll('kbd')).map((key) => key.textContent).join(' + ');
}

/** What the panel actually shows, intent by intent. */
function readPanel(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>('[data-slot="guide-intent"]')).map((intent) => ({
    name: intent.querySelector('h3')!.textContent,
    inputs: Array.from(intent.querySelectorAll<HTMLElement>('[data-slot="guide-input"]')).map((input) => ({
      keys: keyText(input),
      marker: input.querySelector<HTMLElement>('[data-slot="guide-marker"]')?.textContent ?? null,
    })),
  }));
}

test('is a manual: intent on the left, every way to express it on the right', () => {
  const panel = mount();
  try {
    const dialog = panel.dialog()!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('h2')?.textContent).toBe('操作说明');

    expect(readPanel(dialog)).toEqual([
      {
        name: '书写',
        inputs: [
          { keys: '鼠标左键', marker: null },
          { keys: '手写笔', marker: null },
          { keys: '单指拖动', marker: t('guide.settingMarker', settingLabel('fingerDrawing'), true) },
        ],
      },
      {
        name: '擦除',
        inputs: [
          { keys: '鼠标右键', marker: null },
          { keys: '按住不动', marker: t('guide.settingMarker', settingLabel('holdToErase'), true) },
        ],
      },
      {
        name: '平移',
        inputs: [
          { keys: '空格 + 拖动', marker: null },
          { keys: 'Ctrl + 拖动', marker: null },
          { keys: '鼠标中键 + 拖动', marker: null },
          { keys: '单指拖动', marker: t('guide.settingMarker', settingLabel('fingerDrawing'), false) },
          { keys: '双指拖动', marker: null },
        ],
      },
      {
        name: '缩放',
        inputs: [
          { keys: '鼠标滚轮', marker: null },
          { keys: '双指拖动', marker: null },
        ],
      },
      {
        name: '撤销',
        inputs: [
          { keys: 'Ctrl + Z', marker: null },
          { keys: '鼠标后退键', marker: null },
        ],
      },
      {
        name: '重做',
        inputs: [
          { keys: 'Ctrl + Shift + Z', marker: null },
          { keys: '鼠标前进键', marker: null },
        ],
      },
    ]);

    // The catalog is the only copy of the list; the assertion above is the
    // screen, so this keeps them from drifting apart silently.
    expect(guideIntents('ctrl').map((intent) => t(intent.name))).toEqual(['书写', '擦除', '平移', '缩放', '撤销', '重做']);
  } finally {
    panel.destroy();
  }
});

test('names a setting only where a switch can change the input, in the settings panel own words', () => {
  const panel = mount();
  try {
    const rows = readPanel(panel.dialog()!);
    const marked = rows
      .flatMap((intent) => intent.inputs.map((input) => ({ intent: intent.name, ...input })))
      .filter((input) => input.marker !== null);
    // "No switch" is the norm and needs no saying; these three are the exceptions.
    expect(marked.map((input) => `${input.intent}/${input.keys}`))
      .toEqual(['书写/单指拖动', '擦除/按住不动', '平移/单指拖动']);
    // One gesture, two intents: the markers have to say which position each line
    // needs, or the pair reads as a contradiction.
    expect(marked.map((input) => input.marker)).toEqual([
      t('guide.settingMarker', settingLabel('fingerDrawing'), true),
      t('guide.settingMarker', settingLabel('holdToErase'), true),
      t('guide.settingMarker', settingLabel('fingerDrawing'), false),
    ]);

    // The same words must work in both places: this is the one cross-surface
    // assertion the marker exists for.
    const settingsContainer = document.createElement('div');
    document.body.append(settingsContainer);
    const settingsRoot = createRoot(settingsContainer);
    try {
      act(() => settingsRoot.render(
        <OverlayStackProvider>
          <SettingsDialog
            open
            value="30"
            onValueChange={vi.fn()}
            renderResolution="auto"
            onRenderResolutionChange={vi.fn()}
            positionSmoothingStrength={20}
            onPositionSmoothingStrengthChange={vi.fn()}
            speedSmoothingStrength={20}
            onSpeedSmoothingStrengthChange={vi.fn()}
            fingerDrawingEnabled
            onFingerDrawingEnabledChange={vi.fn()}
            holdToEraseEnabled
            onHoldToEraseEnabledChange={vi.fn()}
            devicePixelRatio={2}
            onExportDiagnostics={() => {}}
            locale="zh-CN"
            onLocaleChange={() => Promise.resolve()}
            onOpenChange={vi.fn()}
          />
        </OverlayStackProvider>,
      ));
      const settings = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
      const labels = Array.from(settings.querySelectorAll('span[id$="-label"]')).map((label) => label.textContent);
      expect(labels).toContain(settingLabel('fingerDrawing'));
      expect(labels).toContain(settingLabel('holdToErase'));
    } finally {
      act(() => settingsRoot.unmount());
      settingsContainer.remove();
    }
  } finally {
    panel.destroy();
  }
});

test('in English the guide quotes the setting name the English settings panel shows', () => {
  // Resolving English is the startup path with different inputs: the guide reads it
  // the same way it reads Chinese, with no provider and no per-language branch.
  initLocale(null, ['en-US']);
  try {
    const panel = mount();
    try {
      const markers = Array.from(panel.dialog()!.querySelectorAll<HTMLElement>('[data-slot="guide-marker"]'))
        .map((marker) => marker.textContent);
      expect(markers).toEqual([
        t('guide.settingMarker', settingLabel('fingerDrawing'), true),
        t('guide.settingMarker', settingLabel('holdToErase'), true),
        t('guide.settingMarker', settingLabel('fingerDrawing'), false),
      ]);
      // The manual itself is interface copy too: intents and tokens follow the
      // language, while the key caps stay as the keyboard prints them.
      const dialog = panel.dialog()!;
      expect(Array.from(dialog.querySelectorAll('[data-slot="guide-intent-name"]')).map((name) => name.textContent))
        .toEqual(['Write', 'Erase', 'Pan', 'Zoom', 'Undo', 'Redo']);
      expect(dialog.querySelector<HTMLElement>('[role="region"]')?.getAttribute('aria-label')).toBe('Input Guide content');
      expect(dialog.querySelector('h2')?.textContent).toBe('Input Guide');
      const caps = Array.from(dialog.querySelectorAll('kbd')).map((cap) => cap.textContent);
      expect(caps).toContain('Ctrl');
      expect(caps).toContain('Z');
      expect(caps).toContain('One-finger drag');
      expect(caps.join(' ')).not.toMatch(/[\u3400-\u9fff]/);
      expect(dialog.textContent).not.toMatch(/[\u3400-\u9fff]/);
    } finally {
      panel.destroy();
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('names the platform primary modifier the Canvas actually uses for pan', () => {
  for (const [primary, modifier, other] of [
    ['ctrl', 'Ctrl', '⌘'],
    ['meta', '⌘', 'Ctrl'],
  ] as const) {
    const panel = mount({ primary });
    try {
      const text = panel.dialog()!.textContent!;
      expect(text).toContain(modifier);
      expect(text).not.toContain(other);
      const documented = guideIntents(primary as PrimaryPanModifier)
        .flatMap((intent) => intent.inputs)
        .filter((input) => input.keys.map(tokenText).includes(modifier));
      expect(documented.length).toBeGreaterThan(0);
    } finally {
      panel.destroy();
    }
  }
});

test('closes from the close button, Escape and the backdrop', async () => {
  for (const close of ['button', 'escape', 'backdrop'] as const) {
    const panel = mount();
    try {
      const dialog = panel.dialog()!;
      if (close === 'button') {
        act(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭操作说明"]')!.click());
      } else if (close === 'escape') {
        act(() => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
      } else {
        const backdrop = document.querySelector<HTMLElement>('[role="presentation"]')!;
        expect(backdrop).not.toBeNull();
        act(() => { backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })); });
      }
      expect(panel.onOpenChange).toHaveBeenLastCalledWith(false);
      await vi.waitFor(() => expect(panel.dialog()).toBeNull());
    } finally {
      panel.destroy();
    }
  }
});

test('is two columns: intent on the left, one input per line on the right', () => {
  const panel = mount();
  try {
    const dialog = panel.dialog()!;
    const intents = Array.from(dialog.querySelectorAll<HTMLElement>('[data-slot="guide-intent"]'));
    expect(intents).toHaveLength(6);

    let previousTop = -Infinity;
    for (const intent of intents) {
      const label = intent.querySelector<HTMLElement>('[data-slot="guide-intent-name"]')!;
      const inputsBox = intent.querySelector<HTMLElement>('[data-slot="guide-inputs"]')!;
      // Left column, right column — a regression here reads as "the manual
      // turned back into a list".
      expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(inputsBox.getBoundingClientRect().left + 1);

      const inputs = Array.from(inputsBox.querySelectorAll<HTMLElement>('[data-slot="guide-input"]'));
      // One per line: no two inputs of the same intent share a row, and they
      // share one left edge.
      const tops = inputs.map((input) => Math.round(input.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(tops.length);
      const lefts = inputs.map((input) => Math.round(input.getBoundingClientRect().left));
      expect(new Set(lefts).size).toBe(1);

      expect(intent.getBoundingClientRect().top).toBeGreaterThan(previousTop);
      previousTop = intent.getBoundingClientRect().top;
    }
  } finally {
    panel.destroy();
  }
});

test('fits a 360px viewport without widening a line past the dialog edge', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const panel = mount();
  try {
    await page.viewport(360, 640);
    const dialog = panel.dialog()!;
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(640);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);

    // Same split as the release notes next door: the title row carries the
    // template library's padding, and the body spans the dialog's inner width so
    // the manual scrolls against the edge.
    const header = dialog.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    const dialogRect = dialog.getBoundingClientRect();
    const headerStyle = getComputedStyle(header);
    expect(headerStyle.paddingTop).toBe('12px');
    expect(headerStyle.paddingLeft).toBe('14.4px');
    expect(Math.abs(dialog.querySelector('h2')!.getBoundingClientRect().left - (dialogRect.left + 14.4))).toBeLessThanOrEqual(1);

    const body = panel.body()!;
    const bodyRect = body.getBoundingClientRect();
    expect(Math.abs(bodyRect.right - (dialogRect.right - 1))).toBeLessThanOrEqual(1);
    const style = getComputedStyle(body);
    expect(style.overflowY).toBe('auto');
    expect(style.overscrollBehaviorY).toBe('contain');
    expect(body.getAttribute('tabindex')).toBe('0');

    // Long inputs (空格 + 拖动, 鼠标中键 + 拖动) have to wrap inside the column
    // rather than push the dialog wider than the viewport.
    const inputs = Array.from(dialog.querySelectorAll<HTMLElement>('[data-slot="guide-input"]'));
    for (const input of inputs) expect(input.getBoundingClientRect().right).toBeLessThanOrEqual(bodyRect.right + 1);

    act(() => body.focus());
    expect(document.activeElement).toBe(body);
  } finally {
    panel.destroy();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
