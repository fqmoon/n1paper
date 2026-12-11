// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Messages } from './messages';

/**
 * The translation, shaped by the source table rather than by a second
 * declaration of the same keys. English follows `docs/terminology/app.md` for
 * the names it already fixes (Finger Drawing, Hold to Erase) instead of
 * inventing a second vocabulary in the interface.
 *
 * A message whose parameters only one language uses still takes them: the pair
 * has to accept the same arguments, so the call site does not learn which
 * language it is speaking to.
 */
export const english: Messages = {
  'settings.interface.title': 'Interface',
  'settings.language.title': 'Language',
  'settings.language.failed': 'Could not switch language: your work was not saved. Try again once it saves.',
  'setting.fingerDrawing.label': 'Finger Drawing',
  'setting.holdToErase.label': 'Hold to Erase',
  'setting.helpLabel': (name) => `${name} help`,
  'guide.settingMarker': (name, on) => `Requires ${name} ${on ? 'on' : 'off'}`,

  'boot.error.startFailed': 'The application could not start',

  'boot.status.openingWorkspace': 'Opening workspace',
  'boot.status.startingEngine': 'Starting drawing engine',
  'boot.status.openingPaper': 'Opening current Paper',

  'boot.failure.tag': 'Startup failed',
  'boot.failure.versionsLabel': 'Browsers with WebGPU',
  'boot.failure.stepsLabel': 'Things to try',
  'boot.failure.retry': 'Retry',
  'boot.failure.readme': 'Read the README',
  'boot.failure.report': 'Report a problem',
  'boot.failure.insecureContext.title': 'This address is not HTTPS',
  'boot.failure.insecureContext.lead':
    'WebGPU only works in a secure context. A browser serving this page over http:// never hands WebGPU to it, so nothing can be drawn here.',
  'boot.failure.insecureContext.steps': [
    'Open this site over https://.',
    'For local development use http://localhost or http://127.0.0.1; both count as secure contexts.',
  ],
  'boot.failure.noNavigatorGpu.title': 'This browser has no WebGPU',
  'boot.failure.noNavigatorGpu.lead':
    '-1paper runs every layer as a WGSL shader on the GPU. Without WebGPU there is nothing to draw with — this is not a slow load.',
  'boot.failure.noNavigatorGpu.versions': [
    'Chrome / Edge 113 or newer (Windows, macOS, ChromeOS)',
    'Chrome 144 or newer (Linux, with an Intel Gen12 or newer GPU)',
    'Chrome 121 or newer (Android 12 or newer)',
    'Safari 26 or newer (macOS 26, iOS 26)',
    'Firefox 141 or newer (Windows only)',
  ],
  'boot.failure.noNavigatorGpu.steps': [
    'If you opened this inside WeChat, QQ, Feishu or an IDE preview, copy the address into desktop Chrome or Edge.',
    'If you ever turned off a WebGPU experiment flag, turn it back on and reload the page.',
  ],
  'boot.failure.noAdapter.title': 'This machine has no usable GPU',
  'boot.failure.noAdapter.lead':
    'The browser supports WebGPU but found no graphics card it can draw with. That is usually the machine, not the browser version.',
  'boot.failure.noAdapter.steps': [
    'Open chrome://gpu and check whether the WebGPU line says Hardware accelerated.',
    'In Chrome settings → System, turn on "Use graphics acceleration when available", then restart the browser.',
    'Virtual machines, remote desktops and cloud hosts have no GPU passthrough by default; try a physical machine.',
    'Linux needs a working Vulkan driver: vulkaninfo has to list a device.',
  ],
  'boot.failure.deviceLost.title': 'The GPU device was lost while starting',
  'boot.failure.deviceLost.lead':
    'The graphics driver was reset. Papers you already saved are not overwritten; reloading tries again.',
  'boot.failure.deviceLost.steps': [
    'Close other pages or programs using the GPU, then retry.',
    'If it is lost every time, update the graphics driver.',
  ],
  'boot.failure.unknown.title': 'The application did not start',
  'boot.failure.unknown.lead':
    'Something unexpected happened during startup and the first frame never drew. A reload usually clears a one-off problem.',
  'boot.failure.unknown.steps': [
    'Reload the page and try again.',
    'If it fails every time, paste the technical line below into an issue.',
  ],
};
