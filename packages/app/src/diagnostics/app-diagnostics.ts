// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * App-owned diagnostics runtime: one always-on recorder, the console capture
 * that feeds it, and the single export entry the Settings dialog calls.
 *
 * It is installed at boot rather than opened by hand because the interesting
 * failures are intermittent: waiting for the user to start recording would
 * miss them. Exporting is a read of what is already buffered.
 */

import { N1Paper } from 'n1paper';

import { APP_VERSION } from '../app-version';

import { downloadDiagnostics } from './app-diagnostics-archive';
import { installConsoleCapture } from './console-capture';
import { describeElement } from './describe-element';
import { formatDiagnostics, readDiagnosticsEnvironment } from './format';
import { DiagnosticsRecorder } from './recorder';

export const diagnosticsRecorder = new DiagnosticsRecorder();

let uninstallCapture: (() => void) | null = null;

/**
 * Log every press wherever it lands. A panel toggle is not on the Canvas, so
 * without this the log would show a hover change with no visible cause: the
 * only thing that connects the two is "which control was touched just before".
 */
function installUiMarkers(windowTarget: Window): () => void {
  const onPointerDown = (event: PointerEvent) => {
    diagnosticsRecorder.recordConsole('log', `[ui] pointerdown ${event.pointerType || 'unknown'}`
      + ` @${event.clientX.toFixed(1)},${event.clientY.toFixed(1)} target=${describeElement(event.target)}`);
  };
  windowTarget.addEventListener('pointerdown', onPointerDown, { capture: true });
  return () => windowTarget.removeEventListener('pointerdown', onPointerDown, { capture: true });
}

/** Patch the shared console and install the fatal-error hooks. Idempotent. */
export function installAppDiagnostics({
  consoleTarget = console,
  windowTarget = window,
}: { consoleTarget?: Console; windowTarget?: Window } = {}): void {
  if (uninstallCapture) return;
  const uninstallUi = installUiMarkers(windowTarget);
  const uninstallConsole = installConsoleCapture({ sink: diagnosticsRecorder, consoleTarget, windowTarget });
  uninstallCapture = () => {
    uninstallUi();
    uninstallConsole();
  };
}

/** The exported text, built from a snapshot of the current buffers. */
export function buildDiagnosticsText(generatedAt: Date = new Date()): string {
  return formatDiagnostics(diagnosticsRecorder.snapshot(), readDiagnosticsEnvironment(APP_VERSION, N1Paper.version), generatedAt);
}

/** Read the buffers, format them, and hand the archive to the download path. */
export function exportAppDiagnostics(): void {
  downloadDiagnostics(buildDiagnosticsText());
}
