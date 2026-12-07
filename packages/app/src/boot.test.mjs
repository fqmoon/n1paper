// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import { WebGPUUnavailableError } from 'n1paper';
import indexHtml from '../index.html?raw';
import { finishBoot, setBootStatus, showBootError, showBootFailure } from './boot';
import { BOOT_FAILURE_COPY, classifyBootFailure } from './boot-failure';

function installBootMarkup() {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  document.body.innerHTML = parsed.body.innerHTML;
}

beforeEach(() => {
  installBootMarkup();
});

test('ships a static sibling overlay and keeps the root inert', () => {
  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  const status = document.querySelector('#boot-status-text');
  const dots = document.querySelector('.boot-activity-dots');

  expect(root?.hasAttribute('inert')).toBe(true);
  expect(root?.nextElementSibling).toBe(overlay);
  expect(overlay?.getAttribute('role')).toBe('status');
  expect(overlay?.getAttribute('aria-live')).toBe('polite');
  expect(status?.textContent).toBe('Loading application');
  expect(dots?.getAttribute('aria-hidden')).toBe('true');
});

test('includes a static module-load failure fallback', () => {
  expect(indexHtml).toContain('window.__n1paperStaticBootError');
  // A capture-phase listener, not an `onerror` attribute: the build emits its own
  // entry tag and drops attributes it did not write.
  expect(indexHtml).toContain("addEventListener('error'");
  expect(indexHtml).toContain("target.tagName === 'SCRIPT'");
  expect(indexHtml).not.toContain('onerror=');
});

test('updates the loading status until a terminal state is reached', () => {
  setBootStatus('Loading WASM');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('Loading WASM');

  finishBoot();
  setBootStatus('Late status');
  expect(document.querySelector('#boot-overlay')).toBeNull();
});

test('removes inert before removing the overlay on success and is idempotent', () => {
  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  const removals = [];
  const originalRemove = overlay.remove.bind(overlay);
  overlay.remove = () => {
    removals.push(root.hasAttribute('inert'));
    originalRemove();
  };

  finishBoot();
  finishBoot();

  expect(removals).toEqual([false]);
  expect(root.hasAttribute('inert')).toBe(false);
});

test('keeps the root inert and exposes a terminal accessible error', () => {
  showBootError('WebGPU unavailable');
  setBootStatus('Late status');

  const root = document.querySelector('#root');
  const overlay = document.querySelector('#boot-overlay');
  expect(root?.hasAttribute('inert')).toBe(true);
  expect(overlay?.getAttribute('role')).toBe('alert');
  expect(overlay?.getAttribute('aria-live')).toBe('assertive');
  expect(overlay?.getAttribute('data-state')).toBe('error');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('WebGPU unavailable');

  finishBoot();
  expect(document.querySelector('#boot-overlay')).not.toBeNull();
});

test('keeps the failure page hidden and links it to the published addresses', () => {
  const page = document.querySelector('#boot-failure');
  expect(page?.hasAttribute('hidden')).toBe(true);
  expect(page?.getAttribute('tabindex')).toBe('-1');
  expect(document.querySelector('#boot-failure-readme')?.getAttribute('href')).toBe(
    'https://github.com/fqmoon/n1paper#readme',
  );
  expect(document.querySelector('#boot-failure-report')?.getAttribute('href')).toContain(
    '/issues/new?template=bug_report.yml',
  );
});

test('replaces the loading line with the explanation a missing adapter needs', () => {
  const retry = vi.fn();
  showBootFailure({ kind: 'no-adapter', detail: 'Failed to get WebGPU adapter' }, retry);

  const overlay = document.querySelector('#boot-overlay');
  const copy = BOOT_FAILURE_COPY['no-adapter'];
  expect(overlay?.getAttribute('role')).toBe('alert');
  expect(overlay?.getAttribute('data-state')).toBe('error');
  // The page carries its own heading, so the one-line status must not repeat it.
  expect(document.querySelector('.boot-status')?.hasAttribute('hidden')).toBe(true);

  const page = document.querySelector('#boot-failure');
  expect(page?.hasAttribute('hidden')).toBe(false);
  expect(document.activeElement).toBe(page);
  expect(document.querySelector('#boot-failure-title')?.textContent).toBe(copy.title);
  expect(document.querySelector('#boot-failure-lead')?.textContent).toBe(copy.lead);
  expect(document.querySelectorAll('#boot-failure-steps-list li')).toHaveLength(copy.steps.length);
  // A newer browser does not produce an adapter, so the version list stays away.
  expect(document.querySelector('#boot-failure-versions')?.hasAttribute('hidden')).toBe(true);
  expect(document.querySelector('#boot-failure-detail-text')?.textContent).toBe(
    'Failed to get WebGPU adapter',
  );

  const report = document.querySelector('#boot-failure-report');
  expect(report?.getAttribute('href')).toContain(encodeURIComponent(`[site] ${copy.title}`));

  document.querySelector('#boot-failure-retry').click();
  expect(retry).toHaveBeenCalledTimes(1);
});

test('keeps the version on the overlay before any script has run', () => {
  const version = document.querySelector('#boot-overlay .boot-version');

  expect(version).not.toBeNull();
  expect(version?.textContent).toBe('-1paper app@%N1PAPER_APP_VERSION% sdk@%N1PAPER_SDK_VERSION%');
  // Outside the failure page: the module-load fallback has no page to put it in.
  expect(version?.closest('#boot-failure')).toBeNull();
});

test('keeps the version visible on a terminal error without the failure page', () => {
  showBootError('Failed to load application');

  const version = document.querySelector('#boot-overlay .boot-version');
  expect(version).not.toBeNull();
  expect(version?.textContent).toBe('-1paper app@%N1PAPER_APP_VERSION% sdk@%N1PAPER_SDK_VERSION%');
});

test('keeps the version visible under the failure page', () => {
  showBootFailure({ kind: 'no-adapter', detail: 'Failed to get adapter' }, () => {});

  expect(document.querySelector('#boot-overlay .boot-version')?.textContent).toBe(
    '-1paper app@%N1PAPER_APP_VERSION% sdk@%N1PAPER_SDK_VERSION%',
  );
});

test('lists browser versions only for a browser that lacks WebGPU', () => {
  showBootFailure({ kind: 'no-navigator-gpu', detail: 'WebGPU not supported by this browser' }, () => {});

  const copy = BOOT_FAILURE_COPY['no-navigator-gpu'];
  expect(document.querySelector('#boot-failure-versions')?.hasAttribute('hidden')).toBe(false);
  expect(document.querySelectorAll('#boot-failure-versions-list li')).toHaveLength(
    copy.versions.length,
  );
  expect(document.body.textContent).toContain('Safari 26');
});

test('keeps the root inert and the first failure after a second report', () => {
  showBootFailure({ kind: 'no-adapter', detail: 'first' }, () => {});
  showBootFailure({ kind: 'unknown', detail: 'second' }, () => {});

  expect(document.querySelector('#root')?.hasAttribute('inert')).toBe(true);
  expect(document.querySelector('#boot-failure-detail-text')?.textContent).toBe('first');
  expect(document.querySelector('#boot-failure-title')?.textContent).toBe(
    BOOT_FAILURE_COPY['no-adapter'].title,
  );
});

test('explains every failure kind it can be handed', () => {
  for (const [kind, copy] of Object.entries(BOOT_FAILURE_COPY)) {
    expect(copy.title, kind).not.toBe('');
    expect(copy.lead, kind).not.toBe('');
    expect(copy.steps.length, kind).toBeGreaterThan(0);
  }
});

test('classifies the SDK error and keeps other throws as unknown', () => {
  expect(classifyBootFailure(new WebGPUUnavailableError('no-adapter', 'Failed to get adapter'))).toEqual({
    kind: 'no-adapter',
    detail: 'Failed to get adapter',
  });
  expect(classifyBootFailure(new WebGPUUnavailableError('insecure-context', 'Needs HTTPS'))).toEqual({
    kind: 'insecure-context',
    detail: 'Needs HTTPS',
  });
  expect(classifyBootFailure(new Error('wasm failed to instantiate'))).toEqual({
    kind: 'unknown',
    detail: 'wasm failed to instantiate',
  });
  expect(classifyBootFailure('plain string')).toEqual({ kind: 'unknown', detail: 'plain string' });
});
