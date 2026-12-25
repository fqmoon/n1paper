// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';

import { App } from './app';
import { AppErrorBoundary, describeBootError } from './app-error-boundary';
import { showBootError } from './boot';
import { installAppDiagnostics } from './diagnostics/app-diagnostics';
import { initLocale } from './i18n/i18n';
import { registerServiceWorker } from './service-worker';
import { requestPersistentStorage } from './storage/persistent-storage';
import './style.css';

// The interface language is resolved once, before anything renders: whatever
// draws the first frame has to be in the language the reader gets, and
// `<html lang>` has to agree with it. Changing it later means reloading.
initLocale();

// Started before the first render, so console output and boot failures are
// already being recorded. Modules only declare code at import time, so nothing
// that matters is logged before this line runs.
installAppDiagnostics();

try {
  const root = document.querySelector('#root');
  if (!root) throw new Error('Application root is missing');
  createRoot(root).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>,
  );
} catch (error) {
  showBootError(describeBootError(error));
}

// Production only, and deliberately off the render path: offline startup is an
// enhancement, never a precondition for the interface to appear.
registerServiceWorker();

// Also off the render path: asking the browser to keep the local database is a
// hint, and a refusal or an unsupported browser must not affect startup.
void requestPersistentStorage();
