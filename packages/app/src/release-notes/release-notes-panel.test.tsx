// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { page, userEvent } from 'vitest/browser';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { APP_VERSION } from '@/app-version';
import { initLocale } from '@/i18n/i18n';

import type { Release } from './changelog';
import { changelogUrlFor } from './app-changelog';
import { ReleaseNotesPanel, type ReleaseNotesPanelProps } from './release-notes-panel';
import { RELEASE_NOTES_VERSION_STORAGE_KEY } from './previous-version';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENGLISH_RELEASE: Release = {
  version: '0.51.0',
  date: '2026-12-10',
  groups: [
    { name: 'Added', items: ['Release notes are here.'] },
    { name: 'Fixed', items: ['Fixed it.'] },
  ],
};

const RELEASE: Release = {
  version: '0.51.0',
  date: '2026-12-10',
  groups: [
    { name: '新增', items: ['版本说明面板上线。', '写得很长的一条，用来确认换行之后第二行与第一行的文字左边缘对齐，而不是缩进到圆点下面。'] },
    { name: '修复', items: ['修好了。'] },
  ],
};

beforeEach(() => {
  window.localStorage.removeItem(RELEASE_NOTES_VERSION_STORAGE_KEY);
});

function mount(overrides: Partial<Omit<ReleaseNotesPanelProps, 'open' | 'onOpenChange'>> = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  const onOpenChange = vi.fn();

  function Harness() {
    const [open, setOpen] = useState(true);
    return <OverlayStackProvider>
      <ReleaseNotesPanel
        open={open}
        onOpenChange={(next) => { onOpenChange(next); setOpen(next); }}
        release={RELEASE}
        previousVersion={null}
        {...overrides}
      />
    </OverlayStackProvider>;
  }

  act(() => root.render(<Harness />));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="版本说明"]');
  const body = () => dialog()?.querySelector<HTMLElement>('[role="region"][aria-label="版本说明内容"]') ?? null;
  return {
    container,
    root,
    dialog,
    body,
    onOpenChange,
    destroy: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('shows the newest release, names the previous version and offers the full history', async () => {
  const panel = mount({ previousVersion: '0.50.1' });
  try {
    const dialog = panel.dialog()!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('h2')?.textContent).toBe('版本说明');

    const header = dialog.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    // The title row carries the template library's padding, and the class must
    // actually be wired to DialogHeader — a defined-but-unapplied class leaves
    // the title flush against the dialog edge.
    const dialogRect = dialog.getBoundingClientRect();
    const headerStyle = getComputedStyle(header);
    expect(headerStyle.paddingTop).toBe('12px');
    expect(headerStyle.paddingLeft).toBe('14.4px');
    expect(header.getBoundingClientRect().top - dialogRect.top).toBeLessThanOrEqual(2);
    expect(Math.abs(dialog.querySelector('h2')!.getBoundingClientRect().left - (dialogRect.left + 14.4))).toBeLessThanOrEqual(1);
    // Release identity shares the title row; the previous version sits in the
    // footer, so the top edge holds one line of text instead of two.
    expect(header.textContent).toContain('0.51.0');
    expect(header.textContent).toContain('2026-12-10');
    expect(header.textContent).not.toContain('之前用的是');
    const footer = dialog.querySelector<HTMLElement>('[data-slot="dialog-footer"]')!;
    expect(footer.textContent).toContain('之前用的是 0.50.1');

    // Base UI's default target: the close button. The reading region is one Tab
    // away and is asserted in the long-content case below. Focus lands after
    // the dialog's own mount work, so wait for it rather than sampling once.
    await vi.waitFor(() => expect(document.activeElement).toBe(dialog.querySelector('[data-slot="dialog-close"]')));

    expect(Array.from(dialog.querySelectorAll('h3')).map((heading) => heading.textContent)).toEqual(['新增', '修复']);
    expect(panel.body()!.querySelectorAll('li')).toHaveLength(3);

    const link = dialog.querySelector<HTMLAnchorElement>('a')!;
    expect(link.href).toBe(changelogUrlFor('zh-CN'));
    expect(link.textContent).toBe('查看全部更新记录');
    // The words say where it goes; the mark says the press leaves the app.
    expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noreferrer');
  } finally {
    panel.destroy();
  }
});

test('records the shown version so the next launch of the same build stays quiet', () => {
  const panel = mount({ previousVersion: '0.50.1' });
  try {
    expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);
  } finally {
    panel.destroy();
  }
  // Closing the panel keeps the record: the version was shown, whether or not
  // the user read to the bottom.
  expect(window.localStorage.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY)).toBe(APP_VERSION);
});

test('drops the previous-version segment when there is nothing valid to name', () => {
  const panel = mount({ previousVersion: null });
  try {
    const text = panel.dialog()!.textContent!;
    expect(text).toContain('0.51.0');
    expect(text).not.toContain('之前用的是');
    expect(text).not.toContain('··');
  } finally {
    panel.destroy();
  }
});

test('falls back to one sentence when the document could not be read', () => {
  const panel = mount({ release: null, previousVersion: null });
  try {
    const dialog = panel.dialog()!;
    expect(dialog.textContent).toContain('这一版的更新记录没有读到。');
    expect(dialog.querySelectorAll('h3')).toHaveLength(0);
    expect(dialog.querySelector('a')?.textContent).toBe('查看全部更新记录');
  } finally {
    panel.destroy();
  }
});

test('closes from the close button, Escape and the backdrop', async () => {
  for (const close of ['button', 'escape', 'backdrop'] as const) {
    const panel = mount();
    try {
      const dialog = panel.dialog()!;
      if (close === 'button') {
        act(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭版本说明"]')!.click());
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

test('fits a 360px viewport and keeps a focusable, contained scroll region', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const panel = mount({ previousVersion: '0.50.1' });
  try {
    await page.viewport(360, 640);
    const dialog = panel.dialog()!;
    const bounds = dialog.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(360);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(640);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);

    const body = panel.body()!;
    // Same split as the other dialogs: the body spans the dialog's inner width,
    // so its scrollbar sits against the edge while the padding stays inside.
    const dialogRect = dialog.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    expect(Math.abs(bodyRect.right - (dialogRect.right - 1))).toBeLessThanOrEqual(1);
    expect(body.getAttribute('tabindex')).toBe('0');
    const style = getComputedStyle(body);
    expect(style.overflowY).toBe('auto');
    expect(style.overscrollBehaviorY).toBe('contain');

    act(() => body.focus());
    expect(document.activeElement).toBe(body);
  } finally {
    panel.destroy();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

const LONG_RELEASE: Release = {
  version: '0.52.0',
  date: '2026-12-20',
  groups: [
    {
      name: '新增',
      items: Array.from({ length: 10 }, (_, index) => `第 ${index + 1} 条：写得很长的一段说明，用来把正文撑出滚动，并确认滚动发生在正文里而不是弹窗上。`),
    },
    { name: '修复', items: ['最后一条，用来确认滚到底部之后还能看到它。'] },
  ],
};

test('长期内容只在正文里滚动，标题行与底栏不动', async () => {
  const originalViewport = { width: window.innerWidth, height: window.innerHeight };
  const panel = mount({ release: LONG_RELEASE });
  try {
    await page.viewport(360, 420);
    const dialog = panel.dialog()!;
    const body = panel.body()!;
    const header = dialog.querySelector<HTMLElement>('[data-slot="dialog-header"]')!;
    const footer = dialog.querySelector<HTMLElement>('[data-slot="dialog-footer"]')!;

    // The scroll belongs to the body: the dialog's own box never scrolls, which
    // is what keeps the title row and the exit in place.
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight + 1);

    // ...and the scrollbar rides on the dialog's inner edge.
    const dialogRect = dialog.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    expect(Math.abs(bodyRect.right - (dialogRect.right - 1))).toBeLessThanOrEqual(1);

    // Keyboard: the region is in the tab order, so a long release is readable
    // without a pointer.
    act(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭版本说明"]')!.focus());
    await userEvent.tab();
    expect(document.activeElement).toBe(body);

    const headerTop = header.getBoundingClientRect().top;
    const footerBottom = footer.getBoundingClientRect().bottom;
    body.scrollTop = body.scrollHeight;
    expect(body.scrollTop).toBeGreaterThan(0);
    expect(header.getBoundingClientRect().top).toBe(headerTop);
    expect(footer.getBoundingClientRect().bottom).toBe(footerBottom);
    expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(420);
  } finally {
    panel.destroy();
    await page.viewport(originalViewport.width, originalViewport.height);
  }
});

test('英文界面下外壳与更新记录正文都随读者语言显示', () => {
  try {
    // The language is a startup parameter: setting it here is the path a reload takes.
    initLocale(null, ['en-US']);
    const panel = mount({ release: ENGLISH_RELEASE, previousVersion: '0.50.1' });
    try {
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.getAttribute('aria-label')).toBe('Release Notes');
      expect(dialog.querySelector('h2')?.textContent).toBe('Release Notes');
      expect(dialog.querySelector('button[aria-label="Close Release Notes"]')).not.toBeNull();
      expect(dialog.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe('Release Notes content');
      expect(dialog.textContent).toContain('Previously 0.50.1');
      const link = dialog.querySelector<HTMLAnchorElement>('a')!;
      expect(link.textContent).toBe('See all release notes');
      expect(link.href).toBe(changelogUrlFor('en'));
      expect(link.href).toContain('CHANGELOG.en.md');
      expect(link.href).not.toContain('CHANGELOG.md');
      // The body is the English copy of the changelog, headings and items alike.
      expect(Array.from(dialog.querySelectorAll('h3')).map((heading) => heading.textContent)).toEqual(['Added', 'Fixed']);
      expect(dialog.querySelector('[role="region"]')?.textContent).toContain('Release notes are here.');
    } finally {
      panel.destroy();
    }

    const empty = mount({ release: null });
    try {
      expect(document.querySelector<HTMLElement>('[role="dialog"]')!.textContent)
        .toContain('The release notes for this version could not be read.');
    } finally {
      empty.destroy();
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
