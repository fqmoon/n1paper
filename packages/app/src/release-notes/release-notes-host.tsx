// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useState } from 'react';

import { latestRelease } from './app-changelog';
import { readVersionNotesState } from './previous-version';
import { ReleaseNotesPanel } from './release-notes-panel';

export interface ReleaseNotesHostProps {
  /** True once the workspace can be used and nothing failed on the way there. */
  ready: boolean;
}

/**
 * Announces this build's notes once, on the first launch after a version
 * change. The stored version is read at mount and never again: showing the
 * panel records the current version, so a later read would erase the very
 * value this launch is meant to name.
 */
export function ReleaseNotesHost({ ready }: ReleaseNotesHostProps) {
  const [launch] = useState(() => readVersionNotesState());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!ready || !launch.announce) return;
    // A task boundary keeps the dialog off the frame that first shows the
    // workspace, so the app is visibly usable before it is covered.
    const timer = setTimeout(() => setOpen(true), 0);
    return () => clearTimeout(timer);
  }, [ready, launch.announce]);

  return <ReleaseNotesPanel
    open={open}
    release={latestRelease}
    previousVersion={launch.previousVersion}
    onOpenChange={setOpen}
  />;
}
