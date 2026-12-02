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

import { downloadDiagnostics } from './app-diagnostics-archive';
import { installConsoleCapture } from './console-capture';
import { formatDiagnostics, readDiagnosticsEnvironment } from './format';
import { DiagnosticsRecorder } from './recorder';

export const diagnosticsRecorder = new DiagnosticsRecorder();

let uninstallCapture: (() => void) | null = null;

/** Patch the shared console and install the fatal-error hooks. Idempotent. */
export function installAppDiagnostics({
  consoleTarget = console,
  windowTarget = window,
}: { consoleTarget?: Console; windowTarget?: Window } = {}): void {
  if (uninstallCapture) return;
  uninstallCapture = installConsoleCapture({ sink: diagnosticsRecorder, consoleTarget, windowTarget });
}

/** The exported text, built from a snapshot of the current buffers. */
export function buildDiagnosticsText(generatedAt: Date = new Date()): string {
  return formatDiagnostics(diagnosticsRecorder.snapshot(), readDiagnosticsEnvironment(N1Paper.version), generatedAt);
}

/** Read the buffers, format them, and hand the archive to the download path. */
export function exportAppDiagnostics(): void {
  downloadDiagnostics(buildDiagnosticsText());
}
