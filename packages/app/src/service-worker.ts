// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Registers the production service worker that precaches the App shell.
 *
 * Dev, HMR and browser tests run without a worker, so registration is limited
 * to production builds. A failed registration only costs offline startup; it
 * must never surface as a boot failure or an unhandled rejection.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  const report = (error: unknown) => {
    console.warn('Service worker registration failed', error);
  };
  try {
    void navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(report);
  } catch (error) {
    report(error);
  }
}
