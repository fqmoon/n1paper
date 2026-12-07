// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act } from 'react';
import { page } from 'vitest/browser';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import type { RenderResolutionSetting } from './app-settings';
import { feedbackColors, hasMouseHover, settleFeedback, tap } from '@/test-support/input-feedback.helpers';
import { SettingsDialog } from './settings-dialog';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('fits controls and supports hover/click help inside a 360px dialog', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onStrengthChange = vi.fn();
  const onPositionChange = vi.fn();

  try {
    await page.viewport(360, 800);
    await document.fonts.ready;
    act(() => root.render(
      <OverlayStackProvider>
        <SettingsDialog
          open
          value="30"
          onValueChange={vi.fn()}
          renderResolution="auto"
          onRenderResolutionChange={vi.fn()}
          positionSmoothingStrength={20}
          onPositionSmoothingStrengthChange={onPositionChange}
          speedSmoothingStrength={20}
          onSpeedSmoothingStrengthChange={onStrengthChange}
          fingerDrawingEnabled
          onFingerDrawingEnabledChange={vi.fn()}
          holdToEraseEnabled
          onHoldToEraseEnabledChange={vi.fn()}
          devicePixelRatio={2}
          onExportDiagnostics={() => {}}
          onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(800);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    const controls = dialog.querySelectorAll<HTMLElement>('button, [data-slot="slider-control"]');
    // The close button, six help chips, four slider controls and the diagnostics export button.
    expect(controls).toHaveLength(12);
    expect(dialog.querySelectorAll('input[type="range"]')).toHaveLength(4);
    expect(dialog.querySelector('select')).toBeNull();
    expect(dialog.querySelector('#settings-input-heading')?.textContent).toBe('输入');
    const slider = dialog.querySelector<HTMLInputElement>('#speed-smoothing-strength input')!;
    await expect.element(slider).toHaveAccessibleName('粗细平滑强度');
    expect(dialog.querySelector('[aria-label="粗细平滑强度说明"][role="dialog"]')).toBeNull();
    expect(dialog.textContent).not.toContain('对运笔速度变化的响应也越慢');
    expect(slider.value).toBe('20');
    expect([slider.min, slider.max, slider.step]).toEqual(['0', '100', '10']);
    expect(dialog.querySelector('datalist')).toBeNull();
    expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent)).toEqual(
      Array.from({ length: 11 }, (_, i) => String(i * 10)),
    );
    for (const field of dialog.querySelectorAll<HTMLElement>('[data-slot="slider"]')) {
      const track = field.querySelector('[data-slot="slider-track"]')!.getBoundingClientRect();
      const input = field.querySelector<HTMLInputElement>('input')!;
      const thumb = field.querySelector('[data-slot="slider-thumb"]')!.getBoundingClientRect();
      const ratio = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
      expect(Math.abs(thumb.left + thumb.width / 2 - (track.left + track.width * ratio))).toBeLessThanOrEqual(1);
      const ticks = field.querySelectorAll('[data-slot="slider-tick"]');
      ticks.forEach((tick, index) => {
        const rect = tick.getBoundingClientRect();
        expect(Math.abs(rect.left + rect.width / 2 - (track.left + track.width * index / (ticks.length - 1)))).toBeLessThanOrEqual(1);
        expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
        expect(rect.right).toBeLessThanOrEqual(bounds.right);
      });
    }
    expect(dialog.textContent).not.toContain('ms');
    expect(dialog.textContent).not.toContain('估计窗口');
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rect.right).toBeLessThanOrEqual(bounds.right);
      expect(control.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))).toBe(true);
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '0');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onStrengthChange).toHaveBeenLastCalledWith(0);

    const positionSlider = dialog.querySelector<HTMLInputElement>('#position-smoothing-strength input')!;
    await expect.element(positionSlider).toHaveAccessibleName('位置平滑强度');
    expect([positionSlider.value, positionSlider.min, positionSlider.max, positionSlider.step]).toEqual(['20', '0', '100', '10']);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(positionSlider, '0');
      positionSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onPositionChange).toHaveBeenLastCalledWith(0);
    expect(onStrengthChange).toHaveBeenCalledOnce();

    const help = dialog.querySelector<HTMLButtonElement>('button[aria-label="粗细平滑强度说明"]')!;
    const popup = () => dialog.querySelector<HTMLElement>('[role="dialog"][aria-label="粗细平滑强度说明"]');
    const helpBounds = help.getBoundingClientRect();
    const assertDialogUnchanged = () => {
      const current = dialog.getBoundingClientRect();
      expect(current.width).toBe(bounds.width);
      expect(current.height).toBe(bounds.height);
      expect(current.top).toBe(bounds.top);
      expect(current.left).toBe(bounds.left);
    };
    act(() => {
      help.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
      const position = { clientX: helpBounds.left + helpBounds.width / 2, clientY: helpBounds.top + helpBounds.height / 2 };
      help.dispatchEvent(new MouseEvent('mouseenter', position));
      // Base UI starts its hover rest-delay from mouse movement, not entry alone.
      help.dispatchEvent(new MouseEvent('mousemove', { ...position, bubbles: true }));
    });
    await vi.waitFor(() => expect(popup()).not.toBeNull());
    assertDialogUnchanged();
    expect(popup()?.textContent).toContain('下一笔生效，不平滑笔迹位置');
    const popupBounds = popup()!.getBoundingClientRect();
    expect(popupBounds.left).toBeGreaterThanOrEqual(0);
    expect(popupBounds.right).toBeLessThanOrEqual(360);
    expect(popupBounds.top).toBeGreaterThanOrEqual(0);
    expect(popupBounds.bottom).toBeLessThanOrEqual(800);
    expect(popup()!.contains(document.elementFromPoint(
      popupBounds.left + popupBounds.width / 2, popupBounds.top + popupBounds.height / 2,
    ))).toBe(true);
    act(() => {
      help.dispatchEvent(new MouseEvent('mouseleave', { clientX: 0, clientY: 0, relatedTarget: document.body }));
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 0, bubbles: true }));
    });
    await vi.waitFor(() => expect(popup()).toBeNull());
    assertDialogUnchanged();
    act(() => help.click());
    await vi.waitFor(() => expect(popup()).not.toBeNull());
    assertDialogUnchanged();
    act(() => popup()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await vi.waitFor(() => expect(popup()).toBeNull());
    assertDialogUnchanged();
    const positionHelp = dialog.querySelector<HTMLButtonElement>('button[aria-label="位置平滑强度说明"]')!;
    act(() => positionHelp.click());
    await vi.waitFor(() => expect(dialog.querySelector('[role="dialog"][aria-label="位置平滑强度说明"]')).not.toBeNull());
    expect(dialog.textContent).toContain('急弯和细小转折更容易被拉平');
    expect(dialog.textContent).toContain('下一笔生效，不影响粗细平滑');
    assertDialogUnchanged();
    expect(dialog.isConnected).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test.each([
  { dpr: 0.8, autoPercent: '125', ticks: ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100', '自动'] },
  { dpr: 1, autoPercent: '100', ticks: ['10', '20', '30', '40', '50', '60', '70', '80', '90', '自动'] },
  { dpr: 100 / 80.99, autoPercent: '80.99', ticks: ['10', '20', '30', '40', '50', '60', '70', '自动', '90', '100'] },
  { dpr: 1.25, autoPercent: '80', ticks: ['10', '20', '30', '40', '50', '60', '70', '自动', '90', '100'] },
  // Below the floor the CSS grid still wins and can land between two deciles.
  { dpr: 1.4, autoPercent: '71.43', ticks: ['10', '20', '30', '40', '50', '60', '70', '自动', '80', '90', '100'] },
  // Exactly one point away from 70 stays out of the merge tolerance.
  { dpr: 100 / 71, autoPercent: '71', ticks: ['10', '20', '30', '40', '50', '60', '70', '自动', '80', '90', '100'] },
  { dpr: 100 / 70.99, autoPercent: '70.99', ticks: ['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100'] },
  // The floor makes every DPR above 1 / 0.7 land exactly on 70.
  { dpr: 100 / 70, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100'] },
  { dpr: 1.5, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100'] },
  { dpr: 2, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100'] },
  { dpr: 3, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', '自动', '80', '90', '100'] },
])('orders the automatic resolution by its actual percentage at DPR $dpr', ({ dpr, autoPercent, ticks }) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onResolutionChange = vi.fn();
  const render = (resolution: RenderResolutionSetting = 'auto') => act(() => root.render(
    <OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution={resolution} onRenderResolutionChange={(next) => { onResolutionChange(next); render(next); }}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()} fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()} holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={dpr} onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));

  try {
    render();
    const slider = document.querySelector<HTMLInputElement>('#render-resolution input')!;
    expect(slider.type).toBe('range');
    expect([slider.min, slider.max, slider.step]).toEqual(['0', String(ticks.length - 1), '1']);
    expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent)).toEqual(ticks);
    expect(slider.value).toBe(String(ticks.indexOf('自动')));
    expect(slider.getAttribute('aria-valuetext')).toBe(`自动（当前 ${autoPercent}%）`);
    expect(document.querySelector('#render-resolution output')?.textContent).toBe(`自动（当前 ${autoPercent}%）`);

    render('50');
    ticks.forEach((tick, index) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(index));
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(onResolutionChange).toHaveBeenLastCalledWith(tick === '自动' ? 'auto' : tick);
    });

    // A previously saved manual percent keeps its own readout when the automatic tick sits on it.
    render('70');
    expect(slider.value).toBe(String(ticks.includes('70') ? ticks.indexOf('70') : ticks.indexOf('自动')));
    expect(slider.getAttribute('aria-valuetext')).toBe('70%');
    expect(document.querySelector('#render-resolution output')?.textContent).toBe('70%');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});


test('输入能力：帮助入口触摸开关浮层后清除临时底色', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()} fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()} holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));
    const help = document.querySelector<HTMLButtonElement>('button[aria-label="粗细平滑强度说明"]')!;
    await settleFeedback(help);
    const before = feedbackColors(help);
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('false'));
    await settleFeedback(help);
    if (!hasMouseHover()) expect(feedbackColors(help)).toEqual(before);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('手指书写开关反映设置值、位于输入分区并回传新值', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onFingerDrawingChange = vi.fn();
  const render = (enabled: boolean) => act(() => root.render(<OverlayStackProvider>
    <SettingsDialog
      open value="30" onValueChange={vi.fn()}
      renderResolution="auto" onRenderResolutionChange={vi.fn()}
      positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
      speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
      fingerDrawingEnabled={enabled} onFingerDrawingEnabledChange={onFingerDrawingChange}
      holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
      devicePixelRatio={2} onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
    />
  </OverlayStackProvider>));

  try {
    await page.viewport(360, 800);
    render(true);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
    const control = dialog.querySelector<HTMLInputElement>('#finger-drawing-enabled')!;
    expect(control.type).toBe('checkbox');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.checked).toBe(true);
    await expect.element(control).toHaveAccessibleName('手指书写');
    const inputSection = dialog.querySelector('#settings-input-heading')!.parentElement!;
    expect(inputSection.contains(control)).toBe(true);
    const bounds = dialog.getBoundingClientRect();
    const rect = control.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);

    await tap(control);
    expect(onFingerDrawingChange).toHaveBeenLastCalledWith(false);

    render(false);
    expect(control.checked).toBe(false);
    await tap(control);
    expect(onFingerDrawingChange).toHaveBeenLastCalledWith(true);

    const help = dialog.querySelector<HTMLButtonElement>('button[aria-label="手指书写说明"]')!;
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    const popup = dialog.querySelector<HTMLElement>('[role="dialog"][aria-label="手指书写说明"]')!;
    expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right + 1);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('停顿变橡皮擦开关反映设置值、位于输入分区并回传新值', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onHoldToEraseChange = vi.fn();
  const render = (enabled: boolean) => act(() => root.render(<OverlayStackProvider>
    <SettingsDialog
      open value="30" onValueChange={vi.fn()}
      renderResolution="auto" onRenderResolutionChange={vi.fn()}
      positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
      speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
      fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
      holdToEraseEnabled={enabled} onHoldToEraseEnabledChange={onHoldToEraseChange}
      devicePixelRatio={2} onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
    />
  </OverlayStackProvider>));

  try {
    await page.viewport(360, 800);
    render(true);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
    const control = dialog.querySelector<HTMLInputElement>('#hold-to-erase-enabled')!;
    expect(control.type).toBe('checkbox');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.checked).toBe(true);
    await expect.element(control).toHaveAccessibleName('停顿变橡皮擦');
    const inputSection = dialog.querySelector('#settings-input-heading')!.parentElement!;
    expect(inputSection.contains(control)).toBe(true);
    const bounds = dialog.getBoundingClientRect();
    const rect = control.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);

    await tap(control);
    expect(onHoldToEraseChange).toHaveBeenLastCalledWith(false);

    render(false);
    expect(control.checked).toBe(false);
    await tap(control);
    expect(onHoldToEraseChange).toHaveBeenLastCalledWith(true);

    const help = dialog.querySelector<HTMLButtonElement>('button[aria-label="停顿变橡皮擦说明"]')!;
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    const popup = dialog.querySelector<HTMLElement>('[role="dialog"][aria-label="停顿变橡皮擦说明"]')!;
    expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right + 1);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('exports the diagnostics archive from the dialog and confirms it', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onExportDiagnostics = vi.fn();

  try {
    act(() => root.render(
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
          onExportDiagnostics={onExportDiagnostics}
          onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="设置"]')!;
    const button = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((item) => item.textContent?.trim() === '导出');
    expect(button).toBeDefined();
    expect(button!.getAttribute('aria-describedby')).toBe('diagnostics-log-label');

    const status = dialog.querySelector<HTMLElement>('.ui-status')!;
    expect(status.classList.contains('ui-status--visible')).toBe(false);

    await tap(button!);
    expect(onExportDiagnostics).toHaveBeenCalledTimes(1);
    expect(status.textContent).toBe('诊断日志已下载');
    expect(status.classList.contains('ui-status--visible')).toBe(true);

    await vi.waitFor(() => expect(status.classList.contains('ui-status--visible')).toBe(false), { timeout: 4000 });
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
