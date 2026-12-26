// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act } from 'react';
import { page, userEvent } from 'vitest/browser';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { initLocale, t } from '@/i18n/i18n';
import { DEFAULT_POSITION_SMOOTHING_STRENGTH } from '@/input/position-smoothing';
import { DEFAULT_SPEED_SMOOTHING_STRENGTH } from '@/input/speed-smoothing';
import type { RenderResolutionSetting } from './app-settings';
import { feedbackColors, hasMouseHover, settleFeedback, tap } from '@/test-support/input-feedback.helpers';
import { settingLabel } from './setting-labels';
import { SettingsDialog, type SettingsDialogProps } from './settings-dialog';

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
          locale="zh-CN"
          onLocaleChange={() => Promise.resolve()}
          onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const speedHelpName = t('setting.helpLabel', t('setting.speedSmoothing.label'));
    const positionHelpName = t('setting.helpLabel', t('setting.positionSmoothing.label'));
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(800);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);

    // The dialog shell must never be the thing that scrolls: the body slot is the
    // scrolling region, so its content is allowed to overflow.
    const header = dialog.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    const body = dialog.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight + 1);

    // Title row on the dialog's top inner edge, body spanning its inner width so the
    // scrollbar rides on the edge instead of floating inside the padding.
    expect(Math.abs(header.getBoundingClientRect().top - (bounds.top + 1))).toBeLessThanOrEqual(1);
    expect(Math.abs(body.getBoundingClientRect().right - (bounds.right - 1))).toBeLessThanOrEqual(1);
    expect(body.getAttribute('tabindex')).toBe('0');
    const controls = dialog.querySelectorAll<HTMLElement>('button, [data-slot="slider-control"]');
    // The close button, seven help chips, four slider controls, the diagnostics
    // export button, the storage grant button and the two language options.
    expect(controls).toHaveLength(16);
    expect(dialog.querySelectorAll('input[type="range"]')).toHaveLength(4);
    expect(dialog.querySelector('select')).toBeNull();
    expect(dialog.querySelector('#settings-input-heading')?.textContent).toBe(t('settings.section.input'));
    const slider = dialog.querySelector<HTMLInputElement>('#speed-smoothing-strength input')!;
    await expect.element(slider).toHaveAccessibleName(t('setting.speedSmoothing.label'));
    expect(dialog.querySelector(`[aria-label="${speedHelpName}"][role="dialog"]`)).toBeNull();
    expect(dialog.textContent).not.toContain(t('setting.speedSmoothing.help', DEFAULT_SPEED_SMOOTHING_STRENGTH));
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
      // Controls below the fold exist only after the body scrolls to them.
      control.scrollIntoView({ block: 'nearest' });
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
    await expect.element(positionSlider).toHaveAccessibleName(t('setting.positionSmoothing.label'));
    expect([positionSlider.value, positionSlider.min, positionSlider.max, positionSlider.step]).toEqual(['20', '0', '100', '10']);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(positionSlider, '0');
      positionSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onPositionChange).toHaveBeenLastCalledWith(0);
    expect(onStrengthChange).toHaveBeenCalledOnce();

    const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${speedHelpName}"]`)!;
    const popup = () => dialog.querySelector<HTMLElement>(`[role="dialog"][aria-label="${speedHelpName}"]`);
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
    expect(popup()?.textContent).toContain(t('setting.speedSmoothing.help', DEFAULT_SPEED_SMOOTHING_STRENGTH));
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
    const positionHelp = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${positionHelpName}"]`)!;
    act(() => positionHelp.click());
    await vi.waitFor(() => expect(dialog.querySelector(`[role="dialog"][aria-label="${positionHelpName}"]`)).not.toBeNull());
    expect(dialog.textContent).toContain(t('setting.positionSmoothing.help', DEFAULT_POSITION_SMOOTHING_STRENGTH));
    assertDialogUnchanged();
    expect(dialog.isConnected).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test.each([
  { dpr: 0.8, autoPercent: '125', ticks: ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100', 'auto'] },
  { dpr: 1, autoPercent: '100', ticks: ['10', '20', '30', '40', '50', '60', '70', '80', '90', 'auto'] },
  { dpr: 100 / 80.99, autoPercent: '80.99', ticks: ['10', '20', '30', '40', '50', '60', '70', 'auto', '90', '100'] },
  { dpr: 1.25, autoPercent: '80', ticks: ['10', '20', '30', '40', '50', '60', '70', 'auto', '90', '100'] },
  // Below the floor the CSS grid still wins and can land between two deciles.
  { dpr: 1.4, autoPercent: '71.43', ticks: ['10', '20', '30', '40', '50', '60', '70', 'auto', '80', '90', '100'] },
  // Exactly one point away from 70 stays out of the merge tolerance.
  { dpr: 100 / 71, autoPercent: '71', ticks: ['10', '20', '30', '40', '50', '60', '70', 'auto', '80', '90', '100'] },
  { dpr: 100 / 70.99, autoPercent: '70.99', ticks: ['10', '20', '30', '40', '50', '60', 'auto', '80', '90', '100'] },
  // The floor makes every DPR above 1 / 0.7 land exactly on 70.
  { dpr: 100 / 70, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', 'auto', '80', '90', '100'] },
  { dpr: 1.5, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', 'auto', '80', '90', '100'] },
  { dpr: 2, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', 'auto', '80', '90', '100'] },
  { dpr: 3, autoPercent: '70', ticks: ['10', '20', '30', '40', '50', '60', 'auto', '80', '90', '100'] },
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
        devicePixelRatio={dpr} onExportDiagnostics={() => {}} locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));

  try {
    render();
    const slider = document.querySelector<HTMLInputElement>('#render-resolution input')!;
    expect(slider.type).toBe('range');
    expect([slider.min, slider.max, slider.step]).toEqual(['0', String(ticks.length - 1), '1']);
    expect(Array.from(slider.closest('[data-slot="slider"]')!.querySelectorAll('[data-slot="slider-tick"]')).map((tick) => tick.textContent))
      .toEqual(ticks.map((tick) => tick === 'auto' ? t('setting.renderResolution.auto') : tick));
    expect(slider.value).toBe(String(ticks.indexOf('auto')));
    expect(slider.getAttribute('aria-valuetext')).toBe(t('setting.renderResolution.autoCurrent', autoPercent));
    expect(document.querySelector('#render-resolution output')?.textContent).toBe(t('setting.renderResolution.autoCurrent', autoPercent));

    render('50');
    ticks.forEach((tick, index) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(index));
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(onResolutionChange).toHaveBeenLastCalledWith(tick === 'auto' ? 'auto' : tick);
    });

    // A previously saved manual percent keeps its own readout when the automatic tick sits on it.
    render('70');
    expect(slider.value).toBe(String(ticks.includes('70') ? ticks.indexOf('70') : ticks.indexOf('auto')));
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
        devicePixelRatio={2} onExportDiagnostics={() => {}} locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));
    const help = document.querySelector<HTMLButtonElement>(`button[aria-label="${t('setting.helpLabel', t('setting.speedSmoothing.label'))}"]`)!;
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
      devicePixelRatio={2} onExportDiagnostics={() => {}} locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
    />
  </OverlayStackProvider>));

  try {
    await page.viewport(360, 800);
    render(true);
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const control = dialog.querySelector<HTMLInputElement>('#finger-drawing-enabled')!;
    expect(control.type).toBe('checkbox');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.checked).toBe(true);
    await expect.element(control).toHaveAccessibleName(settingLabel('fingerDrawing'));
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

    const helpLabel = t('setting.helpLabel', settingLabel('fingerDrawing'));
    const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${helpLabel}"]`)!;
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    const popup = dialog.querySelector<HTMLElement>(`[role="dialog"][aria-label="${helpLabel}"]`)!;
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
      devicePixelRatio={2} onExportDiagnostics={() => {}} locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
    />
  </OverlayStackProvider>));

  try {
    await page.viewport(360, 800);
    render(true);
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const control = dialog.querySelector<HTMLInputElement>('#hold-to-erase-enabled')!;
    expect(control.type).toBe('checkbox');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.checked).toBe(true);
    await expect.element(control).toHaveAccessibleName(settingLabel('holdToErase'));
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

    const helpLabel = t('setting.helpLabel', settingLabel('holdToErase'));
    const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${helpLabel}"]`)!;
    await tap(help);
    await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    const popup = dialog.querySelector<HTMLElement>(`[role="dialog"][aria-label="${helpLabel}"]`)!;
    expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right + 1);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('语言分组显示当前语言，把选择交给业务，保存失败时说明没有落盘', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onLocaleChange = vi.fn()
    .mockRejectedValueOnce(new Error('storage full'))
    .mockResolvedValue(undefined);

  try {
    act(() => root.render(<OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} locale="zh-CN" onLocaleChange={onLocaleChange}
        onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const section = dialog.querySelector('#settings-interface-heading')!.parentElement!;
    // First row of the body: the language decides how every section below reads.
    expect(section).toBe(dialog.querySelector('[data-slot="dialog-body"]')!.firstElementChild);
    const group = section.querySelector<HTMLElement>('[role="radiogroup"]')!;
    // The row's own words name the group; the heading above it names the section.
    await expect.element(group).toHaveAccessibleName(t('settings.language.title'));
    expect(section.querySelector('h2')?.textContent).toBe(t('settings.interface.title'));

    // One right-hand control column for the whole panel: the language buttons line up
    // with the rows below instead of starting at the section's left edge.
    const exportButton = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((item) => item.textContent?.trim() === t('setting.diagnosticsLog.export'))!;
    expect(Math.abs(group.getBoundingClientRect().right - exportButton.getBoundingClientRect().right)).toBeLessThanOrEqual(1);

    const options = Array.from(group.querySelectorAll<HTMLButtonElement>('[data-selection-item]'));
    // Each language names itself; translating these would show "Chinese" inside an English UI.
    expect(options.map((option) => option.textContent)).toEqual(['简体中文', 'English']);
    expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual(['true', 'false']);

    // Picking the language already in use is not a switch.
    await tap(options[0]);
    expect(onLocaleChange).not.toHaveBeenCalled();

    // The group is controlled by the language of this page load, so it must not move
    // before the reload; a pick that could not be saved says why instead.
    await tap(options[1]);
    expect(onLocaleChange).toHaveBeenLastCalledWith('en');
    expect(options[0].getAttribute('aria-checked')).toBe('true');
    const status = section.querySelector<HTMLElement>('.ui-status')!;
    expect(status.textContent).toBe(t('settings.language.failed'));
    await vi.waitFor(() => expect(status.classList.contains('ui-status--visible')).toBe(true));

    // A failed switch must not leave the group refusing the next attempt.
    await tap(options[1]);
    expect(onLocaleChange).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(status.classList.contains('ui-status--visible')).toBe(false));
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
          locale="zh-CN"
          onLocaleChange={() => Promise.resolve()}
          onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const button = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((item) => item.textContent?.trim() === t('setting.diagnosticsLog.export'));
    expect(button).toBeDefined();
    expect(button!.getAttribute('aria-describedby')).toBe('diagnostics-log-label');

    // Scoped to its own section: the panel has more than one inline status, and the
    // first one in the document is the language group's.
    const diagnosticsSection = dialog.querySelector('#settings-diagnostics-heading')!.parentElement!;
    const status = diagnosticsSection.querySelector<HTMLElement>('.ui-status')!;
    expect(status.classList.contains('ui-status--visible')).toBe(false);

    // The live region stays mounted while empty, but an inline appearance must not
    // hold a row open: an empty slot here would leave a gap under the diagnostics row.
    expect(status.getBoundingClientRect().height).toBe(0);
    expect(status.getAttribute('aria-live')).toBe('polite');

    // The touch helper taps viewport coordinates without scrolling: the storage
    // section above pushes diagnostics out of the default viewport.
    button!.scrollIntoView({ block: 'center' });
    await tap(button!);
    expect(onExportDiagnostics).toHaveBeenCalledTimes(1);
    expect(status.textContent).toBe(t('setting.diagnosticsLog.exported'));
    expect(status.classList.contains('ui-status--visible')).toBe(true);
    expect(status.getBoundingClientRect().height).toBeGreaterThan(0);

    await vi.waitFor(() => expect(status.classList.contains('ui-status--visible')).toBe(false), { timeout: 4000 });
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('矮视口下只有正文滚动，标题行与关闭入口留在原处', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await page.viewport(360, 480);
    await document.fonts.ready;
    act(() => root.render(<OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}} locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const header = dialog.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    const body = dialog.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
    const close = dialog.querySelector<HTMLElement>('[data-slot="dialog-close"]')!;

    // Base UI focuses the popup's first focusable control; the body's new tab stop
    // must not steal it.
    await vi.waitFor(() => expect(document.activeElement).toBe(close));

    // The shell fits the visible area instead of letting both ends be clipped by it.
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(480);

    // The scroll belongs to the body, so the dialog's own box never scrolls.
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight + 1);

    const headerTop = header.getBoundingClientRect().top;
    const closeTop = close.getBoundingClientRect().top;
    body.scrollTop = body.scrollHeight;
    expect(body.scrollTop).toBeGreaterThan(0);
    expect(header.getBoundingClientRect().top).toBe(headerTop);
    expect(close.getBoundingClientRect().top).toBe(closeTop);

    // The last section is reachable: scrolling to the end brings the export into view.
    const exportButton = [...body.querySelectorAll<HTMLButtonElement>('button')]
      .find((item) => item.textContent?.trim() === t('setting.diagnosticsLog.export'))!;
    const bodyRect = body.getBoundingClientRect();
    const exportRect = exportButton.getBoundingClientRect();
    expect(exportRect.top).toBeGreaterThanOrEqual(bodyRect.top - 1);
    expect(exportRect.bottom).toBeLessThanOrEqual(bodyRect.bottom + 1);
    expect(exportButton.contains(document.elementFromPoint(
      exportRect.left + exportRect.width / 2, exportRect.top + exportRect.height / 2,
    ))).toBe(true);

    // Keyboard: the region joins the tab order, so a long panel is readable without a pointer.
    act(() => close.focus());
    await userEvent.tab();
    expect(document.activeElement).toBe(body);
    expect(getComputedStyle(body).outlineStyle).not.toBe('none');
    // Keyboard scrolling itself is not asserted: in this headless session even a plain
    // scrollable div ignores the arrow keys, so a failing key press would report the
    // harness rather than the dialog. Focusability and the focus ring are what this
    // harness can hold.

    // Help pops stay inside the dialog now that the shell clips its overflow. Measure
    // only after the positioner settles: Base UI reports the popup before placing it,
    // and an unplaced popup sits at the dialog's own corner, so measuring early would
    // pass without testing anything. Both the topmost and the lowest chip are covered.
    const popupFor = (label: string) => dialog.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('setting.helpLabel', label)}"]`);
    const settle = async (measure: () => DOMRect) => {
      let previous = measure();
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const next = measure();
        if (Math.abs(next.top - previous.top) < 0.5 && Math.abs(next.left - previous.left) < 0.5) return next;
        previous = next;
      }
      throw new Error('帮助气泡没有稳定下来');
    };
    for (const label of [t('setting.renderResolution.label'), t('setting.diagnosticsLog.label')]) {
      const chip = body.querySelector<HTMLButtonElement>(`button[aria-label="${t('setting.helpLabel', label)}"]`)!;
      chip.scrollIntoView({ block: 'nearest' });
      act(() => chip.click());
      await vi.waitFor(() => expect(popupFor(label)).not.toBeNull());
      const popupRect = await settle(() => popupFor(label)!.getBoundingClientRect());
      const dialogRect = dialog.getBoundingClientRect();
      const chipRect = chip.getBoundingClientRect();
      // Anchored to its own chip rather than left sitting at the dialog's corner.
      const distance = popupRect.bottom <= chipRect.top
        ? chipRect.top - popupRect.bottom
        : popupRect.top - chipRect.bottom;
      expect(distance).toBeLessThan(20);
      expect(popupRect.left).toBeGreaterThanOrEqual(dialogRect.left - 1);
      expect(popupRect.right).toBeLessThanOrEqual(dialogRect.right + 1);
      expect(popupRect.top).toBeGreaterThanOrEqual(dialogRect.top - 1);
      expect(popupRect.bottom).toBeLessThanOrEqual(dialogRect.bottom + 1);
      act(() => chip.click());
      await vi.waitFor(() => expect(popupFor(label)).toBeNull());
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('英文界面下设置面板按英文取词', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const strengthHelpName = () => t('setting.helpLabel', t('setting.speedSmoothing.label'));

  try {
    // The language is a startup parameter: fixing it here is the same path a reload
    // takes, not a test-only switch.
    initLocale(null, ['en-US']);
    act(() => root.render(<OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} locale="en" onLocaleChange={() => Promise.resolve()}
        onExportDiagnostics={() => {}} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    expect(dialog.getAttribute('aria-label')).toBe('Settings');
    expect(dialog.querySelector('#settings-rendering-heading')?.textContent).toBe('Rendering');
    expect(dialog.querySelector('#settings-input-heading')?.textContent).toBe('Input');
    expect(dialog.querySelector('#settings-diagnostics-heading')?.textContent).toBe('Diagnostics');
    expect(dialog.textContent).toContain('Render Resolution');
    expect(dialog.textContent).toContain('Frame Rate');

    // A readout with a name: the tick text and the value text both come from the table.
    const slider = dialog.querySelector<HTMLInputElement>('#speed-smoothing-strength input')!;
    await expect.element(slider).toHaveAccessibleName('Thickness Smoothing');
    expect(slider.getAttribute('aria-valuetext')).toBe('20');

    const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${strengthHelpName()}"]`)!;
    act(() => help.click());
    await vi.waitFor(() => expect(dialog.querySelector(`[role="dialog"][aria-label="${strengthHelpName()}"]`)).not.toBeNull());
    expect(dialog.textContent).toContain(t('setting.speedSmoothing.help', DEFAULT_SPEED_SMOOTHING_STRENGTH));
    expect(dialog.textContent).toContain('the default is');

    const exportButton = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((item) => item.textContent?.trim() === 'Export')!;
    expect(exportButton).toBeDefined();
    expect(dialog.textContent).not.toContain('诊断日志');
  } finally {
    act(() => root.unmount());
    container.remove();
    initLocale(null, ['zh-CN']);
  }
});

test('点击文案不操作控件，只在有帮助按钮时打开同一帮助', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onFingerDrawingChange = vi.fn();
  const onHoldToEraseChange = vi.fn();
  const onResolutionChange = vi.fn();
  const onSpeedChange = vi.fn();
  const onPositionChange = vi.fn();
  const onExportDiagnostics = vi.fn();

  try {
    act(() => root.render(<OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={onResolutionChange}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={onPositionChange}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={onSpeedChange}
        fingerDrawingEnabled onFingerDrawingEnabledChange={onFingerDrawingChange}
        holdToEraseEnabled onHoldToEraseEnabledChange={onHoldToEraseChange}
        devicePixelRatio={2} onExportDiagnostics={onExportDiagnostics}
        locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>));

    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const toggleCase = async (labelId: string, controlId: string, helpName: string, onChange: ReturnType<typeof vi.fn>) => {
      const label = dialog.querySelector<HTMLElement>(`#${labelId}`)!;
      const control = dialog.querySelector<HTMLInputElement>(`#${controlId}`)!;
      const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${helpName}"]`)!;
      await tap(label);
      expect(onChange).not.toHaveBeenCalled();
      expect(control.checked).toBe(true);
      await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
      await tap(label);
      await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('false'));
    };
    await toggleCase(
      'finger-drawing-enabled-label',
      'finger-drawing-enabled',
      t('setting.helpLabel', settingLabel('fingerDrawing')),
      onFingerDrawingChange,
    );
    await toggleCase(
      'hold-to-erase-enabled-label',
      'hold-to-erase-enabled',
      t('setting.helpLabel', settingLabel('holdToErase')),
      onHoldToEraseChange,
    );

    const sliderCases = [
      {
        id: 'render-resolution',
        helpName: t('setting.helpLabel', t('setting.renderResolution.label')),
        onChange: onResolutionChange,
      },
      {
        id: 'speed-smoothing-strength',
        helpName: t('setting.helpLabel', t('setting.speedSmoothing.label')),
        onChange: onSpeedChange,
      },
      {
        id: 'position-smoothing-strength',
        helpName: t('setting.helpLabel', t('setting.positionSmoothing.label')),
        onChange: onPositionChange,
      },
    ];
    for (const item of sliderCases) {
      const label = dialog.querySelector<HTMLElement>(`#${item.id}-label`)!;
      const slider = dialog.querySelector<HTMLInputElement>(`#${item.id} input`)!;
      const help = dialog.querySelector<HTMLButtonElement>(`button[aria-label="${item.helpName}"]`)!;
      const value = slider.value;
      await tap(label);
      expect(item.onChange).not.toHaveBeenCalled();
      expect(slider.value).toBe(value);
      expect(document.activeElement).not.toBe(slider);
      await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
      await tap(label);
      await vi.waitFor(() => expect(help.getAttribute('aria-expanded')).toBe('false'));
    }

    const frameLabel = dialog.querySelector<HTMLElement>('#animation-frame-rate-label')!;
    const frameSlider = dialog.querySelector<HTMLInputElement>('#animation-frame-rate input')!;
    const frameValue = frameSlider.value;
    expect(dialog.querySelector(`button[aria-label="${t('setting.helpLabel', t('setting.frameRate.label'))}"]`)).toBeNull();
    await tap(frameLabel);
    expect(frameSlider.value).toBe(frameValue);
    expect(document.activeElement).not.toBe(frameSlider);
    expect(dialog.querySelector('[data-slot="help-popover"][data-open]')).toBeNull();

    const diagnosticsLabel = dialog.querySelector<HTMLElement>('#diagnostics-log-label')!;
    const diagnosticsHelp = dialog.querySelector<HTMLButtonElement>(
      `button[aria-label="${t('setting.helpLabel', t('setting.diagnosticsLog.label'))}"]`,
    )!;
    diagnosticsLabel.scrollIntoView({ block: 'center' });
    await tap(diagnosticsLabel);
    expect(onExportDiagnostics).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(diagnosticsHelp.getAttribute('aria-expanded')).toBe('true'));
    await tap(diagnosticsLabel);
    await vi.waitFor(() => expect(diagnosticsHelp.getAttribute('aria-expanded')).toBe('false'));
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('存储分区按当前状态显示持久化与用量，未读到时不说成保证', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (storageStatus?: SettingsDialogProps['storageStatus']) => act(() => root.render(
    <OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}}
        storageStatus={storageStatus}
        locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));

  try {
    await page.viewport(360, 800);
    render(undefined);
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    const section = dialog.querySelector('#settings-storage-heading')!.parentElement!;
    expect(dialog.querySelector('#settings-storage-heading')?.textContent).toBe(t('settings.section.storage'));
    const persistence = () => section.querySelector('[data-slot="storage-persistence"]')!.textContent;
    const usage = () => section.querySelector('[data-slot="storage-usage"]')!.textContent;
    expect(persistence()).toBe(t('setting.storagePersistence.pending'));
    expect(usage()).toBe(t('setting.storageUsage.unavailable'));

    render({ persistence: 'granted', usage: 1536 });
    expect(persistence()).toBe(t('setting.storagePersistence.granted'));
    expect(usage()).toBe('1.5 KB');

    render({ persistence: 'denied', usage: 2 * 1024 * 1024 });
    expect(persistence()).toBe(t('setting.storagePersistence.denied'));
    expect(usage()).toBe('2 MB');

    render({ persistence: 'unsupported', usage: null });
    expect(persistence()).toBe(t('setting.storagePersistence.unsupported'));
    expect(usage()).toBe(t('setting.storageUsage.unavailable'));

    const bounds = dialog.getBoundingClientRect();
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  } finally {
    act(() => root.unmount());
    container.remove();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('存储分区紧随界面，授予按钮只在未授予且提供申请动作时可点', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onGrantStorage = vi.fn(async () => 'granted' as const);
  const render = (storageStatus: SettingsDialogProps['storageStatus'], grantStorage?: SettingsDialogProps['onGrantStorage']) => act(() => root.render(
    <OverlayStackProvider>
      <SettingsDialog
        open value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}}
        storageStatus={storageStatus} onGrantStorage={grantStorage}
        locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));

  try {
    render({ persistence: 'denied', usage: 0 }, onGrantStorage);
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${t('settings.title')}"]`)!;
    expect([...dialog.querySelectorAll('h2')].map((heading) => heading.id)
      .filter((id) => id.startsWith('settings-'))).toEqual([
      'settings-interface-heading',
      'settings-storage-heading',
      'settings-rendering-heading',
      'settings-input-heading',
      'settings-diagnostics-heading',
    ]);
    const grant = dialog.querySelector<HTMLButtonElement>('#storage-persistence-grant')!;
    expect(grant.textContent).toBe(t('setting.storagePersistence.grant'));
    expect(grant.disabled).toBe(false);

    // Only the denied state may ask; every other state leaves the button disabled.
    render({ persistence: 'granted', usage: 0 }, onGrantStorage);
    expect(grant.disabled).toBe(true);
    render({ persistence: 'unsupported', usage: null }, onGrantStorage);
    expect(grant.disabled).toBe(true);
    render(null, onGrantStorage);
    expect(grant.disabled).toBe(true);

    // Without a way to ask there is nothing the button could do.
    render({ persistence: 'denied', usage: 0 });
    expect(grant.disabled).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('授予点击按结果给出短暂提示，未授予提示使用警告色', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let outcome: 'granted' | 'denied' | 'unsupported' = 'granted';
  const onGrantStorage = vi.fn(async () => outcome);
  const render = (open: boolean) => act(() => root.render(
    <OverlayStackProvider>
      <SettingsDialog
        open={open} value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}}
        storageStatus={{ persistence: 'denied', usage: 0 }} onGrantStorage={onGrantStorage}
        locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));
  const tokenColor = (status: HTMLElement, token: string) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${token})`;
    status.parentElement!.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };

  try {
    render(true);
    const grant = document.querySelector<HTMLButtonElement>('#storage-persistence-grant')!;
    const section = document.querySelector('#settings-storage-heading')!.parentElement!;
    const status = section.querySelector<HTMLElement>('.ui-status')!;
    expect(status.classList.contains('ui-status--visible')).toBe(false);

    await tap(grant);
    expect(onGrantStorage).toHaveBeenCalledTimes(1);
    expect(status.textContent).toBe(t('setting.storagePersistence.grantedFeedback'));
    expect(status.classList.contains('ui-status--visible')).toBe(true);
    expect(status.classList.contains('ui-status--success')).toBe(true);
    expect(getComputedStyle(status).color).toBe(tokenColor(status, '--success-fg'));
    await vi.waitFor(() => expect(status.classList.contains('ui-status--visible')).toBe(false), { timeout: 4000 });

    outcome = 'denied';
    await tap(grant);
    expect(status.textContent).toBe(t('setting.storagePersistence.deniedFeedback'));
    expect(status.classList.contains('ui-status--visible')).toBe(true);
    expect(status.classList.contains('ui-status--warning')).toBe(true);
    expect(getComputedStyle(status).color).toBe(tokenColor(status, '--warning-fg'));
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('申请中按钮禁用防连点，关闭再打开不显示旧结果，失败后恢复可点', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let resolveGrant!: (value: 'granted') => void;
  const onGrantStorage = vi.fn(() => new Promise<'granted'>((resolve) => { resolveGrant = resolve; }));
  const render = (open: boolean, handler?: SettingsDialogProps['onGrantStorage']) => act(() => root.render(
    <OverlayStackProvider>
      <SettingsDialog
        open={open} value="30" onValueChange={vi.fn()}
        renderResolution="auto" onRenderResolutionChange={vi.fn()}
        positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
        speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
        fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
        holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
        devicePixelRatio={2} onExportDiagnostics={() => {}}
        storageStatus={{ persistence: 'denied', usage: 0 }} onGrantStorage={handler ?? onGrantStorage}
        locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
      />
    </OverlayStackProvider>,
  ));

  try {
    render(true);
    const grant = () => document.querySelector<HTMLButtonElement>('#storage-persistence-grant')!;
    const status = () => document.querySelector('#settings-storage-heading')!.parentElement!.querySelector<HTMLElement>('.ui-status')!;

    await tap(grant());
    expect(onGrantStorage).toHaveBeenCalledTimes(1);
    expect(grant().disabled).toBe(true);
    await tap(grant());
    expect(onGrantStorage).toHaveBeenCalledTimes(1);

    // Close while the request is still running, reopen: the abandoned result must not appear.
    render(false);
    await act(async () => { resolveGrant('granted'); });
    render(true);
    expect(grant().disabled).toBe(false);
    expect(status().classList.contains('ui-status--visible')).toBe(false);
    expect(status().textContent).not.toBe(t('setting.storagePersistence.grantedFeedback'));

    // A rejecting request still reports an outcome and frees the button.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rejecting = vi.fn(async (): Promise<'denied'> => { throw new Error('blocked'); });
    render(true, rejecting);
    await tap(grant());
    await vi.waitFor(() => expect(status().textContent).toBe(t('setting.storagePersistence.deniedFeedback')));
    expect(status().classList.contains('ui-status--visible')).toBe(true);
    expect(grant().disabled).toBe(false);
    expect(warn).toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('持久化存储标签旁的问号帮助说明做法与原因', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(
      <OverlayStackProvider>
        <SettingsDialog
          open value="30" onValueChange={vi.fn()}
          renderResolution="auto" onRenderResolutionChange={vi.fn()}
          positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
          speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
          fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
          holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
          devicePixelRatio={2} onExportDiagnostics={() => {}}
          storageStatus={{ persistence: 'denied', usage: 0 }}
          locale="zh-CN" onLocaleChange={() => Promise.resolve()} onOpenChange={vi.fn()}
        />
      </OverlayStackProvider>,
    ));
    const label = document.querySelector<HTMLElement>('#storage-persistence-label')!;
    expect(label.textContent).toBe(t('setting.storagePersistence.label'));
    await tap(label);
    await vi.waitFor(() => expect(document.querySelector('[data-slot="help-popover"][data-open]')?.textContent)
      .toBe(t('setting.storagePersistence.help')));
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
