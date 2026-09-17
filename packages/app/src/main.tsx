// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app';
import { showBootError } from './boot';
import './style.css';

function describeBootError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'Failed to start application';
}

class BootErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: true } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    showBootError(describeBootError(error));
  }

  render(): ReactNode {
    return this.state.hasError ? null : this.props.children;
  }
}

try {
  const root = document.querySelector('#root');
  if (!root) throw new Error('Application root is missing');
  createRoot(root).render(
    <BootErrorBoundary>
      <App />
    </BootErrorBoundary>,
  );
} catch (error) {
  showBootError(describeBootError(error));
}
