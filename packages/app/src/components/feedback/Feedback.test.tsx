// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../../style.css';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';

import { Status } from './Feedback';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function box(style = '') {
  const container = document.createElement('div');
  container.style.cssText = style;
  document.body.append(container);
  return container;
}

test('内嵌状态在隐藏时不占位，可见与淡出时仍占位', () => {
  const container = box('display: grid; gap: 10px;');
  const root = createRoot(container);
  const inline = () => document.querySelector<HTMLElement>('#fb-inline')!;
  const render = (state: { visible?: boolean; fading?: boolean }) => act(() => root.render(<>
    <span id="fb-before">导出</span>
    <Status id="fb-inline" appearance="inline" tone="success" {...state}>诊断日志已下载</Status>
    <span id="fb-after">下一行</span>
  </>));
  try {
    render({ visible: false });
    // Mounted for the live region, but an empty inline status must not open a row:
    // the two neighbours sit one gap apart, not two.
    expect(getComputedStyle(inline()).display).toBe('none');
    expect(inline().getBoundingClientRect().height).toBe(0);
    const before = document.querySelector<HTMLElement>('#fb-before')!.getBoundingClientRect();
    const after = document.querySelector<HTMLElement>('#fb-after')!.getBoundingClientRect();
    expect(after.top - before.bottom).toBeCloseTo(10, 0);

    render({ visible: true });
    expect(getComputedStyle(inline()).display).not.toBe('none');
    expect(inline().classList.contains('ui-status--visible')).toBe(true);
    expect(inline().getBoundingClientRect().height).toBeGreaterThan(0);

    // A fading status is still laid out, otherwise its transition would be cut short.
    render({ fading: true });
    expect(getComputedStyle(inline()).display).not.toBe('none');
    expect(inline().getBoundingClientRect().height).toBeGreaterThan(0);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test('卡片状态不使用内嵌隐藏规则', () => {
  const container = box();
  const root = createRoot(container);
  try {
    act(() => root.render(<Status id="fb-card" visible={false}>已保存</Status>));
    const card = document.querySelector<HTMLElement>('#fb-card')!;
    expect(card.classList.contains('ui-status--inline')).toBe(false);
    expect(getComputedStyle(card).display).not.toBe('none');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
