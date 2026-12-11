// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { bootFailureCopy, type BootFailure } from './boot-failure';
import { t } from './i18n/i18n';

const ROOT_ID = 'root';
const OVERLAY_ID = 'boot-overlay';
const STATUS_ID = 'boot-status-text';
const STATUS_LINE_ID = 'boot-status';
const FAILURE_ID = 'boot-failure';
const ISSUES_URL = 'https://github.com/fqmoon/n1paper/issues/new?template=bug_report.yml';

let terminalOverlay: HTMLElement | null = null;
let terminalState: 'finished' | 'error' | null = null;

function getBootElements() {
  const overlay = document.getElementById(OVERLAY_ID);
  const root = document.getElementById(ROOT_ID);
  const status = document.getElementById(STATUS_ID);

  if (overlay !== terminalOverlay) {
    terminalOverlay = overlay;
    terminalState = null;
  }

  return { overlay, root, status };
}

/**
 * Fill one titled list, or hide its section when the failure has nothing to say
 * there. Hiding the section instead of leaving an empty heading keeps the page
 * honest: an empty "可以试这些" would read as an omission.
 */
function fillList(
  list: HTMLElement | null,
  section: HTMLElement | null,
  items: readonly string[] | undefined,
) {
  if (!list || !section) return;
  list.textContent = '';
  if (!items || items.length === 0) {
    section.hidden = true;
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const entry = document.createElement('li');
    entry.textContent = item;
    fragment.append(entry);
  }
  list.append(fragment);
  section.hidden = false;
}

/**
 * Put a label in front of a link's external mark. The word comes from the message
 * tables, so the static page carries an empty slot instead: the link is only ever
 * revealed by the bundle, which fills it in the reader's language. The mark stays
 * at the end, which is the rule for links that leave the App.
 */
function setLinkLabel(anchor: HTMLElement | null, label: string) {
  if (!anchor) return;
  const slot = anchor.querySelector('[data-link-label]');
  if (slot) slot.textContent = label;
  else anchor.textContent = label;
}

/** The single place a failure state is applied to the overlay. */
function markOverlayFailed(overlay: HTMLElement): void {
  terminalState = 'error';
  overlay.dataset.state = 'error';
  overlay.setAttribute('role', 'alert');
  overlay.setAttribute('aria-live', 'assertive');
}

/** Update the static status shown while the application is booting. */
export function setBootStatus(message: string): void {
  const { status } = getBootElements();
  if (terminalState !== null || !status) return;
  status.textContent = message;
}

/** Remove the boot barrier after the application is ready for interaction. */
export function finishBoot(): void {
  const { overlay, root } = getBootElements();
  if (terminalState !== null) return;
  terminalState = 'finished';

  // The root must become interactive before the covering node is removed.
  root?.removeAttribute('inert');
  overlay?.remove();
}

/**
 * Keep the boot barrier in place and expose a terminal startup error as a single
 * line. Used for failures nobody can classify, and for the module-load fallback
 * that has no HTML beyond the overlay.
 */
export function showBootError(message: string): void {
  const { overlay, status } = getBootElements();
  if (terminalState !== null || !overlay || !status) return;
  markOverlayFailed(overlay);
  status.textContent = message || t('boot.error.startFailed');
}

/**
 * Keep the boot barrier and replace the loading line with a page that explains
 * what failed and what the reader can do. The retry action is injectable so the
 * click can be asserted without navigating the test page away.
 */
export function showBootFailure(
  failure: BootFailure,
  retry: () => void = () => location.reload(),
): void {
  const { overlay, status } = getBootElements();
  if (terminalState !== null || !overlay) return;

  const copy = bootFailureCopy(failure.kind);
  const page = document.getElementById(FAILURE_ID);
  const tag = document.getElementById('boot-failure-tag');
  const title = document.getElementById('boot-failure-title');
  const lead = document.getElementById('boot-failure-lead');
  const versions = document.getElementById('boot-failure-versions');
  const versionsLabel = document.getElementById('boot-failure-versions-label');
  const versionsList = document.getElementById('boot-failure-versions-list');
  const steps = document.getElementById('boot-failure-steps');
  const stepsLabel = document.getElementById('boot-failure-steps-label');
  const stepsList = document.getElementById('boot-failure-steps-list');
  const detail = document.getElementById('boot-failure-detail-text');
  const retryButton = document.getElementById('boot-failure-retry');
  const readme = document.getElementById('boot-failure-readme');
  const report = document.getElementById('boot-failure-report');

  markOverlayFailed(overlay);
  // The failure page carries its own heading, so the one-line status would repeat it.
  document.getElementById(STATUS_LINE_ID)?.setAttribute('hidden', '');

  // The page's own labels are in the message tables rather than in the markup:
  // the shell is part of what the reader sees, so it switches language with the
  // explanation it wraps.
  if (tag) tag.textContent = t('boot.failure.tag');
  if (title) title.textContent = copy.title;
  if (lead) lead.textContent = copy.lead;
  if (versionsLabel) versionsLabel.textContent = t('boot.failure.versionsLabel');
  if (stepsLabel) stepsLabel.textContent = t('boot.failure.stepsLabel');
  fillList(versionsList, versions, copy.versions);
  fillList(stepsList, steps, copy.steps);
  if (detail) detail.textContent = failure.detail;
  if (readme) setLinkLabel(readme, t('boot.failure.readme'));
  if (report) setLinkLabel(report, t('boot.failure.report'));

  if (report instanceof HTMLAnchorElement) {
    report.href = `${ISSUES_URL}&title=${encodeURIComponent(`[site] ${copy.title}`)}`;
  }
  if (retryButton instanceof HTMLButtonElement) {
    retryButton.textContent = t('boot.failure.retry');
    retryButton.onclick = () => retry();
  }

  if (page) {
    page.hidden = false;
    page.focus({ preventScroll: true });
  }
}
