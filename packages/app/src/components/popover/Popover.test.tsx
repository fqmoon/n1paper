// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { act, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import '../../style.css';

import { OverlayStackProvider, useOverlayStackLayer } from '../overlay/OverlayStack';
import { PopoverClose, PopoverContent, PopoverHeader, PopoverRoot, PopoverTitle, PopoverTrigger } from './Popover';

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

function content(slot: string) {
  return document.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
}

function openContent(slot: string) {
  return document.querySelector<HTMLElement>(`[data-slot="${slot}"][data-open]`);
}

function positionerOf(element: HTMLElement) {
  return element.parentElement!;
}

function pressEscape() {
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
}

// The preview provider's userEvent advances timers even with zero delay; keep the
// browser's own frame and timeout scheduling for Base UI's dismiss handling.
async function clickAsUser(element: Element) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => { await userEvent.click(element); });
  } finally {
    vi.useRealTimers();
  }
}

function ToolHarness() {
  const [open, setOpen] = useState(false);
  return <PopoverRoot open={open} onOpenChange={setOpen}>
    <PopoverTrigger id="tool-trigger">打开工具</PopoverTrigger>
    <PopoverContent layer="tool" data-slot="contract-tool" aria-label="工具面板" side="top" sideOffset={8}>
      <PopoverHeader>
        <PopoverTitle>工具</PopoverTitle>
      </PopoverHeader>
      <button type="button">第一个动作</button>
    </PopoverContent>
  </PopoverRoot>;
}

test('portals tool content at the tool layer, focuses it, and restores the trigger after Escape', async () => {
  mount(<ToolHarness />);
  const trigger = document.getElementById('tool-trigger')!;
  act(() => trigger.click());

  const popup = openContent('contract-tool')!;
  expect(popup).not.toBeNull();
  expect(host!.contains(popup)).toBe(false);
  expect(getComputedStyle(positionerOf(popup)).zIndex).toBe('400');
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('第一个动作'));

  pressEscape();
  expect(openContent('contract-tool')).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
});

function DialogProbe() {
  const layer = useOverlayStackLayer(true);
  return <div id="dialog-probe" role="dialog" aria-label="父对话框" style={{ zIndex: layer?.popup }} />;
}

function StackHarness() {
  const [open, setOpen] = useState(true);
  return <OverlayStackProvider>
    <DialogProbe />
    <button type="button" id="stack-close" onClick={() => setOpen(false)}>关闭层</button>
    <PopoverRoot open={open} onOpenChange={setOpen}>
      <PopoverTrigger id="stack-trigger">打开层级面板</PopoverTrigger>
      <PopoverContent layer="stack" data-slot="contract-stack" aria-label="层级面板" side="top">
        <PopoverTitle>层级面板</PopoverTitle>
      </PopoverContent>
    </PopoverRoot>
  </OverlayStackProvider>;
}

test('stacked popovers stay above their dialog and keep that layer through the exit animation', async () => {
  mount(<StackHarness />);
  const popup = openContent('contract-stack')!;
  const positioner = positionerOf(popup);
  const popupLayer = Number(getComputedStyle(positioner).zIndex);
  const dialogLayer = Number(getComputedStyle(document.getElementById('dialog-probe')!).zIndex);
  expect(popupLayer).toBeGreaterThan(dialogLayer);

  act(() => document.getElementById('stack-close')!.click());
  // The portal stays mounted for the closing transition, so the registered layer
  // must not drop until the popup is actually removed.
  const closing = content('contract-stack')!;
  expect(closing.hasAttribute('data-closed')).toBe(true);
  expect(Number(getComputedStyle(positionerOf(closing)).zIndex)).toBe(popupLayer);

  await vi.waitFor(() => expect(content('contract-stack')).toBeNull(), { timeout: 2000 });
});

function NestedHarness() {
  const [outerOpen, setOuterOpen] = useState(true);
  const [innerOpen, setInnerOpen] = useState(false);
  return <OverlayStackProvider>
    <PopoverRoot open={outerOpen} onOpenChange={setOuterOpen}>
      <PopoverTrigger id="outer-trigger">外层</PopoverTrigger>
      <PopoverContent layer="tool" data-slot="contract-outer" aria-label="外层面板">
        <PopoverTitle>外层</PopoverTitle>
        <PopoverRoot open={innerOpen} onOpenChange={setInnerOpen}>
          <PopoverTrigger id="inner-trigger">内层</PopoverTrigger>
          <PopoverContent layer="stack" data-slot="contract-inner" aria-label="内层面板">
            <PopoverHeader>
              <PopoverTitle>内层</PopoverTitle>
              <PopoverClose aria-label="关闭内层面板" />
            </PopoverHeader>
            <button type="button">内层动作</button>
          </PopoverContent>
        </PopoverRoot>
      </PopoverContent>
    </PopoverRoot>
  </OverlayStackProvider>;
}

test('nested popovers portal above their parent and Escape only dismisses the innermost one', async () => {
  mount(<NestedHarness />);
  const outer = openContent('contract-outer')!;
  const innerTrigger = document.getElementById('inner-trigger')! as HTMLButtonElement;

  act(() => innerTrigger.click());
  const inner = openContent('contract-inner')!;
  expect(inner).not.toBeNull();
  expect(inner.parentElement).not.toBe(outer);
  expect(positionerOf(inner)).not.toBe(outer);
  expect(Number(getComputedStyle(positionerOf(inner)).zIndex))
    .toBeGreaterThan(Number(getComputedStyle(positionerOf(outer)).zIndex));

  pressEscape();
  expect(openContent('contract-inner')).toBeNull();
  expect(openContent('contract-outer')).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(innerTrigger));

  pressEscape();
  expect(openContent('contract-outer')).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(document.getElementById('outer-trigger')));
});

function OutsideHarness({ onBehind }: { onBehind(): void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" id="behind-button" onClick={onBehind}>背后控件</button>
    <PopoverRoot open={open} onOpenChange={setOpen}>
      <PopoverTrigger id="outside-trigger">打开外部点击面板</PopoverTrigger>
      <PopoverContent layer="tool" data-slot="contract-outside" aria-label="外部点击面板">
        <PopoverTitle>外部点击</PopoverTitle>
      </PopoverContent>
    </PopoverRoot>
  </>;
}

test('outside press still closes the popover and reaches the control behind it', async () => {
  const behind = vi.fn();
  mount(<OutsideHarness onBehind={behind} />);
  act(() => document.getElementById('outside-trigger')!.click());
  expect(openContent('contract-outside')).not.toBeNull();

  await clickAsUser(document.getElementById('behind-button')!);
  expect(behind).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(openContent('contract-outside')).toBeNull());
});

function LocalHarness() {
  const hostRef = useRef<HTMLDivElement>(null);
  return <div id="dialog-shell" ref={hostRef}>
    <PopoverRoot open>
      <PopoverTrigger>说明</PopoverTrigger>
      <PopoverContent
        layer="local"
        container={hostRef}
        portalClassName="contract-portal"
        positionerClassName="contract-positioner"
        data-slot="contract-local"
        aria-label="帮助浮层"
        side="top"
        sideOffset={8}
      >
        <PopoverTitle>帮助</PopoverTitle>
      </PopoverContent>
    </PopoverRoot>
  </div>;
}

test('keeps local popovers inside their container with the container-owned layer', async () => {
  mount(<LocalHarness />);
  const popup = openContent('contract-local')!;
  const shell = document.getElementById('dialog-shell')!;
  expect(shell.contains(popup)).toBe(true);
  expect(document.querySelector('.contract-portal')).not.toBeNull();
  const positioner = document.querySelector<HTMLElement>('.contract-positioner')!;
  expect(positioner).not.toBeNull();
  expect(getComputedStyle(positioner).zIndex).toBe('1');
});
