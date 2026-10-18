// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { AutosaveScheduler } from '../autosave-scheduler';
import type { CurrentPaperSession } from './current-paper-session';
import type { PaperWorkspace } from './paper-workspace';

/** Runtime resources shared with the current Paper editor. */
export interface WorkspaceSession {
  autosave: AutosaveScheduler;
  currentPaper: CurrentPaperSession;
  workspace: PaperWorkspace;
}
