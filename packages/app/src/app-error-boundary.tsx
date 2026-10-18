// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Component, type ErrorInfo, type ReactNode } from 'react';

import { BlockingFeedback } from './components/feedback/Feedback';
import { showBootError } from './boot';

/** Turn any thrown value into a message the interactive fallback can display. */
export function describeBootError(caught: unknown): string {
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === 'string' && caught) return caught;
  return 'Failed to start application';
}

function bootOverlayIsPresent(): boolean {
  return document.getElementById('boot-overlay') !== null;
}

interface AppErrorBoundaryState {
  message: string | null;
}

/**
 * Keep a usable exit after boot: the static index.html overlay owns startup
 * failures, while a later render failure falls back to the shared blocking view.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { message: null };

  static getDerivedStateFromError(caught: unknown): AppErrorBoundaryState {
    return { message: describeBootError(caught) };
  }

  componentDidCatch(caught: unknown, _info: ErrorInfo): void {
    if (!bootOverlayIsPresent()) return;
    showBootError(describeBootError(caught));
  }

  render(): ReactNode {
    const { message } = this.state;
    if (message === null) return this.props.children;
    // The static overlay covers (and keeps inert) the application during startup.
    if (bootOverlayIsPresent()) return null;
    return (
      <BlockingFeedback title="-1paper" data-slot="app-render-failure">
        <span>{message}</span>
        <span>请刷新页面后重试</span>
      </BlockingFeedback>
    );
  }
}
