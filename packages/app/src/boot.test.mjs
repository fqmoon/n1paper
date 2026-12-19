// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import { WebGPUUnavailableError } from 'n1paper';
import indexHtml from '../index.html?raw';
import { finishBoot, setBootStatus, showBootError, showBootFailure } from './boot';
import { bootFailureCopy, classifyBootFailure } from './boot-failure';
import { initLocale } from './i18n/i18n';
import { resolveLocale } from './i18n/locale';
import { english } from './i18n/messages.en';
import { messages } from './i18n/messages';

const KINDS = ['insecure-context', 'no-navigator-gpu', 'no-adapter', 'device-lost', 'unknown'];

/**
 * The page's own inline scripts, kept as source. They cannot be modules — the
 * whole point is to survive a bundle that never arrives — so they are tested by
 * running the shipped text, not a copy of it.
 */
const SCRIPTS = (() => {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  const inline = (root) => [...root.querySelectorAll('script:not([src])')].map((script) => script.textContent).join('\n');
  return { decision: inline(parsed.head), body: inline(parsed.body) };
})();

function installBootMarkup() {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  // The overlay carries its inline stylesheet in the real document; the tests need
  // it too, because "one language is visible" is a CSS decision, not a markup one.
  for (const style of document.querySelectorAll('style[data-boot-test]')) style.remove();
  for (const style of parsed.querySelectorAll('head style')) {
    const clone = style.cloneNode(true);
    clone.dataset.bootTest = '';
    document.head.append(clone);
  }
  document.body.innerHTML = parsed.body.innerHTML;
  // The page ships `lang="en"`, which is also the fallback. Tests that need
  // another language resolve it the way startup does, through `initLocale`.
  initLocale(null, ['en-US']);
}

/** What a reader actually sees: a hidden ancestor counts, so ask the platform. */
function visibleText(selector) {
  return [...document.querySelectorAll(selector)]
    .filter((node) => node.checkVisibility())
    .map((node) => node.textContent)
    .join('');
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
  expect(dots?.getAttribute('aria-hidden')).toBe('true');
  // Both copies are in the markup; the reader sees the one `lang` selects.
  expect(status?.querySelectorAll('.boot-copy')).toHaveLength(2);
  expect(visibleText('#boot-status-text .boot-copy')).toBe('Loading application');
});

test('picks the launch copy from <html lang> alone, with no script involved', () => {
  try {
    initLocale(null, ['zh-CN']);
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(visibleText('#boot-status-text .boot-copy')).toBe('正在加载应用');
  } finally {
    initLocale(null, ['en-US']);
  }

  expect(visibleText('#boot-status-text .boot-copy')).toBe('Loading application');
});

test('the static markup default is the same answer as the fallback', () => {
  // A script that never runs leaves this `lang` in place, so it has to be the
  // language a reader with no detectable preference should get.
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  expect(parsed.documentElement.lang).toBe(resolveLocale(null, []));
});

test('the stylesheet default side is the same answer as the fallback', () => {
  const fallbackLocale = resolveLocale(null, []);
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  const fallbackCopy = parsed.querySelector(`#boot-status-text .boot-copy[data-locale="${fallbackLocale}"]`)?.textContent;
  expect(fallbackCopy).toBeTruthy();
  // Without a lang attribute no `html[lang^="zh"]` rule matches; the base CSS
  // has to show the same copy the fallback resolves to.
  document.documentElement.removeAttribute('lang');
  expect(visibleText('#boot-status-text .boot-copy')).toBe(fallbackCopy);
});

test('includes a static module-load failure fallback', () => {
  expect(indexHtml).toContain('window.__n1paperStaticBootError');
  // A capture-phase listener, not an `onerror` attribute: the build emits its own
  // entry tag and drops attributes it did not write.
  expect(indexHtml).toContain("addEventListener('error'");
  expect(indexHtml).toContain("target.tagName !== 'SCRIPT'");
  expect(indexHtml).toContain("target.type !== 'module'");
  expect(indexHtml).not.toContain('onerror=');
});

test('reports a failure only for the entry module, never for another script', () => {
  new Function('window', 'document', SCRIPTS.body)(window, document);

  function fireScriptError({ type, src }) {
    const script = document.createElement('script');
    if (type) script.setAttribute('type', type);
    if (src) script.setAttribute('src', src);
    document.body.append(script);
    script.dispatchEvent(new Event('error'));
    script.remove();
  }

  // An injected or third-party script that fails — an extension, a beacon — says
  // nothing about whether the app arrived; painting the line for it would report a
  // failure the reader never had.
  fireScriptError({ type: 'text/javascript', src: `${location.origin}/injected.js` });
  expect(document.querySelector('#boot-overlay')?.hasAttribute('data-state')).toBe(false);

  // The entry module is the one script whose failure leaves the page blank.
  fireScriptError({ type: 'module', src: `${location.origin}/assets/index-test.js` });
  const overlay = document.querySelector('#boot-overlay');
  expect(overlay?.dataset.state).toBe('error');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('The application failed to load');
});

test('keeps every word of the launch copy out of the inline scripts', () => {
  // The scripts decide and fill; the sentences live in the markup, once per
  // language. A sentence inside a script would be a second place to translate.
  for (const source of [SCRIPTS.decision, SCRIPTS.body]) {
    expect(source).not.toMatch(/[\u4e00-\u9fff]/u);
    expect(source).not.toContain('Loading application');
    expect(source).not.toContain('failed to load');
  }
});

test('settles the language before the entry script is even parsed', () => {
  const parsed = new DOMParser().parseFromString(indexHtml, 'text/html');
  const decision = [...parsed.querySelectorAll('script:not([src])')].find((script) =>
    script.textContent.includes('documentElement.lang'),
  );
  const entry = parsed.querySelector('script[src]');

  expect(decision).not.toBeNull();
  expect(decision.parentElement?.tagName).toBe('HEAD');
  // Parsed order matters: a browser paints as it parses, so a decision in the body
  // could let the default language show first.
  expect(decision.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the inline rule and resolveLocale answer the same for every input', () => {
  function decide(input) {
    const documentTarget = { documentElement: { lang: '' } };
    const navigatorTarget = { languages: input.languages };
    if (input.language) navigatorTarget.language = input.language;
    const windowTarget = {
      navigator: navigatorTarget,
      localStorage: {
        getItem() {
          if (input.storageThrows) throw new Error('storage unavailable');
          return input.stored ?? null;
        },
      },
    };
    new Function('window', 'document', SCRIPTS.decision)(windowTarget, documentTarget);
    return documentTarget.documentElement.lang;
  }

  const cases = [
    { stored: 'zh-CN', languages: ['en-US'] },
    { stored: 'en', languages: ['zh-CN'] },
    { stored: 'fr', languages: ['en-GB'] },
    { stored: null, languages: ['zh-CN'] },
    { stored: null, languages: ['zh-Hant-TW'] },
    { stored: null, languages: ['zh_CN'] },
    { stored: null, languages: ['', '   ', 'de-DE', 'zh-CN'] },
    { stored: null, languages: [] },
    { stored: null, languages: ['', '   '] },
    { stored: null, languages: [], language: 'en-GB' },
    { stored: null, languages: [], storageThrows: true },
  ];

  for (const input of cases) {
    expect(decide(input), JSON.stringify(input)).toBe(resolveLocale(input.stored, input.languages));
  }
  // The fallback, spelled out: a page that cannot tell who the reader is speaks
  // English, which is also what the shipped markup says.
  expect(decide({ stored: null, languages: [] })).toBe('en');
});

test('reports a module that never arrived in the language this page resolved', () => {
  new Function('window', 'document', SCRIPTS.body)(window, document);

  expect(visibleText('[data-boot-message="load-failed"]')).toBe('');

  window.__n1paperStaticBootError();
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('The application failed to load');

  installBootMarkup();
  initLocale(null, ['zh-CN']);
  new Function('window', 'document', SCRIPTS.body)(window, document);
  window.__n1paperStaticBootError();
  expect(document.querySelector('#boot-status-text')?.textContent).toBe('界面加载失败');
  initLocale(null, ['en-US']);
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

test('writes the one-line terminal error in the language this page load resolved', () => {
  showBootError('');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe(english['boot.error.startFailed']);

  installBootMarkup();
  initLocale(null, ['zh-CN']);
  showBootError('');
  expect(document.querySelector('#boot-status-text')?.textContent).toBe(messages['boot.error.startFailed']);
  initLocale(null, ['en-US']);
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
  const copy = bootFailureCopy('no-adapter');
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

test('writes the failure page shell in the message tables, not in the markup', () => {
  showBootFailure({ kind: 'no-adapter', detail: 'no gpu' }, () => {});

  expect(document.querySelector('#boot-failure-tag')?.textContent).toBe(english['boot.failure.tag']);
  expect(document.querySelector('#boot-failure-versions-label')?.textContent).toBe(
    english['boot.failure.versionsLabel'],
  );
  expect(document.querySelector('#boot-failure-steps-label')?.textContent).toBe(
    english['boot.failure.stepsLabel'],
  );
  expect(document.querySelector('#boot-failure-retry')?.textContent).toBe(english['boot.failure.retry']);
  // The label goes in front of the mark, so the link still reads as text followed
  // by the external-link mark — the rule for links that leave the App.
  const readme = document.querySelector('#boot-failure-readme');
  expect(readme?.textContent).toBe(english['boot.failure.readme']);
  expect(readme?.lastElementChild?.tagName).toBe('svg');
  expect(document.querySelector('#boot-failure-report')?.textContent).toBe(english['boot.failure.report']);
});

test('explains a failure in whichever language the page load resolved', () => {
  try {
    initLocale(null, ['zh-CN']);
    showBootFailure({ kind: 'no-adapter', detail: 'no gpu' }, () => {});

    expect(document.querySelector('#boot-failure-tag')?.textContent).toBe(messages['boot.failure.tag']);
    expect(document.querySelector('#boot-failure-title')?.textContent).toBe(
      messages['boot.failure.noAdapter.title'],
    );
    expect(document.querySelector('#boot-failure-steps-list li')?.textContent).toBe(
      messages['boot.failure.noAdapter.steps'][0],
    );
  } finally {
    initLocale(null, ['en-US']);
  }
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

  const copy = bootFailureCopy('no-navigator-gpu');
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
    bootFailureCopy('no-adapter').title,
  );
});

test('explains every failure kind it can be handed', () => {
  for (const kind of KINDS) {
    const copy = bootFailureCopy(kind);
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
