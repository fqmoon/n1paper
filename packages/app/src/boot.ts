// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

const ROOT_ID = 'root';
const OVERLAY_ID = 'boot-overlay';
const STATUS_ID = 'boot-status-text';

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

/** Keep the boot barrier in place and expose a terminal startup error. */
export function showBootError(message: string): void {
  const { overlay, status } = getBootElements();
  if (terminalState !== null || !overlay || !status) return;
  terminalState = 'error';
  status.textContent = message || 'Failed to start application';
  overlay.dataset.state = 'error';
  overlay.setAttribute('role', 'alert');
  overlay.setAttribute('aria-live', 'assertive');
}
