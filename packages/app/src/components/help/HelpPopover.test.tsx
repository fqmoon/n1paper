// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type {} from '@vitest/browser-playwright';
import { act, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import '../../style.css';
import { OverlayStackProvider, useOverlayStackLayer } from '../overlay/OverlayStack';
import { HelpPopover } from './HelpPopover';
import { hasMouseHover, tap } from '@/test-support/input-feedback.helpers';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function mount(children: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  act(() => {
    root = createRoot(host!);
    root.render(children);
  });
}

function popupOf(label: string) {
  return document.querySelector<HTMLElement>(`[data-slot="help-popover"][aria-label="${label}"]`);
}

function triggerOf(label: string) {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
}

/** Base UI starts the hover rest-delay from pointer movement, not entry alone. */
function hoverIn(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const position = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  act(() => {
    element.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    element.dispatchEvent(new MouseEvent('mouseenter', position));
    element.dispatchEvent(new MouseEvent('mousemove', { ...position, bubbles: true }));
  });
}

function hoverOut(element: HTMLElement) {
  act(() => {
    element.dispatchEvent(new MouseEvent('mouseleave', { clientX: 0, clientY: 0, relatedTarget: document.body }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 0, bubbles: true }));
  });
}

function pressEscape() {
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
}

test('悬停与点击打开帮助，Escape 关闭并把焦点交回帮助按钮', async () => {
  mount(<><button type="button" id="before-help">前一个控件</button><HelpPopover label="测试帮助说明">帮助正文内容</HelpPopover></>);
  const trigger = triggerOf('测试帮助说明');
  expect(popupOf('测试帮助说明')).toBeNull();

  if (hasMouseHover()) {
    hoverIn(trigger);
    await vi.waitFor(() => expect(popupOf('测试帮助说明')).not.toBeNull());
    expect(popupOf('测试帮助说明')!.textContent).toContain('帮助正文内容');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    hoverOut(trigger);
    await vi.waitFor(() => expect(popupOf('测试帮助说明')).toBeNull());
  }

  act(() => trigger.click());
  await vi.waitFor(() => expect(popupOf('测试帮助说明')).not.toBeNull());
  pressEscape();
  await vi.waitFor(() => expect(popupOf('测试帮助说明')).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));

  // Tab reaches the chip; Enter and Space retain the shared button semantics.
  act(() => document.getElementById('before-help')!.focus());
  await userEvent.tab();
  expect(document.activeElement).toBe(trigger);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(popupOf('测试帮助说明')).not.toBeNull());
  pressEscape();
  await vi.waitFor(() => expect(popupOf('测试帮助说明')).toBeNull());
  await userEvent.keyboard(' ');
  await vi.waitFor(() => expect(popupOf('测试帮助说明')).not.toBeNull());
});

test('touch opens and closes the shared help chip', async () => {
  mount(<HelpPopover label="触摸帮助说明">可点按的帮助</HelpPopover>);
  const trigger = triggerOf('触摸帮助说明');
  await tap(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('true'));
  await tap(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
});

function DisableHarness() {
  const [disabled, setDisabled] = useState(false);
  return <>
    <button type="button" id="disable-help" onClick={() => setDisabled(true)}>禁用帮助</button>
    <HelpPopover label="可禁用帮助说明" disabled={disabled}>可禁用帮助正文</HelpPopover>
  </>;
}

test('disabled 时不能打开，并在禁用时关闭已经显示的帮助', async () => {
  mount(<DisableHarness />);
  const trigger = triggerOf('可禁用帮助说明');
  act(() => trigger.click());
  await vi.waitFor(() => expect(popupOf('可禁用帮助说明')).not.toBeNull());

  act(() => document.getElementById('disable-help')!.click());
  await vi.waitFor(() => expect(popupOf('可禁用帮助说明')).toBeNull());
  const disabledTrigger = triggerOf('可禁用帮助说明');
  expect(disabledTrigger.disabled).toBe(true);

  act(() => disabledTrigger.click());
  hoverIn(disabledTrigger);
  await new Promise<void>(resolve => setTimeout(resolve, 250));
  expect(popupOf('可禁用帮助说明')).toBeNull();
  expect(disabledTrigger.getAttribute('aria-expanded')).toBe('false');
});

function StackProbe() {
  const layer = useOverlayStackLayer(true);
  return <div id="stack-probe" role="dialog" aria-label="父对话框" style={{ zIndex: layer?.popup }} />;
}

test('省略 container 时使用 OverlayStack 层级，传入 container 时进入容器并使用局部层级', async () => {
  mount(<OverlayStackProvider>
    <StackProbe />
    <HelpPopover label="层级帮助说明">层级帮助正文</HelpPopover>
  </OverlayStackProvider>);
  const trigger = triggerOf('层级帮助说明');
  act(() => trigger.click());
  await vi.waitFor(() => expect(popupOf('层级帮助说明')).not.toBeNull());
  const positioner = popupOf('层级帮助说明')!.parentElement!;
  expect(document.body.contains(positioner)).toBe(true);
  expect(getComputedStyle(positioner).zIndex).toBe(String(
    Number(getComputedStyle(document.getElementById('stack-probe')!).zIndex) + 2,
  ));

  act(() => root!.unmount());
  root = undefined;
  host?.remove();

  function LocalHarness() {
    const containerRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(true);
    return <div id="dialog-shell" ref={containerRef}>
      <button type="button" onClick={() => setOpen(false)}>关闭层</button>
      <HelpPopover label="容器帮助说明" container={containerRef} disabled={!open}>容器帮助正文</HelpPopover>
      {open && <span />}
    </div>;
  }
  mount(<LocalHarness />);
  const localTrigger = triggerOf('容器帮助说明');
  act(() => localTrigger.click());
  await vi.waitFor(() => expect(popupOf('容器帮助说明')).not.toBeNull());
  const localPopup = popupOf('容器帮助说明')!;
  const shell = document.getElementById('dialog-shell')!;
  expect(shell.contains(localPopup)).toBe(true);
  expect(getComputedStyle(localPopup.parentElement!).zIndex).toBe('1');
  expect(getComputedStyle(localPopup.parentElement!.parentElement!).position).toBe('absolute');
});

test('窄屏下帮助保持固定宽度，长串文本换行不溢出', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(320, 640);
    function NarrowHarness() {
      const containerRef = useRef<HTMLDivElement>(null);
      return <div ref={containerRef} style={{ width: 280, padding: 8 }}>
        <HelpPopover label="窄屏帮助说明" container={containerRef}>
          {'https://example.test/' + 'abcdefghij'.repeat(20)}
        </HelpPopover>
      </div>;
    }
    mount(<NarrowHarness />);
    act(() => triggerOf('窄屏帮助说明').click());
    await vi.waitFor(() => expect(popupOf('窄屏帮助说明')).not.toBeNull());
    const popup = popupOf('窄屏帮助说明')!;
    const bounds = popup.getBoundingClientRect();
    expect(bounds.width).toBeGreaterThan(240);
    expect(bounds.right).toBeLessThanOrEqual(320);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(640);
    const description = popup.querySelector<HTMLElement>('[data-slot="popover-description"]')!;
    expect(description.scrollWidth).toBeLessThanOrEqual(description.clientWidth + 1);
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth + 1);
    expect(description.getBoundingClientRect().height).toBeGreaterThan(40);
  } finally {
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});
