// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';

import { App } from './app';
import { AppErrorBoundary, describeBootError } from './app-error-boundary';
import { showBootError } from './boot';
import './style.css';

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
