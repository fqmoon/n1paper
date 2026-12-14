// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

import { currentLocale } from '@/i18n/i18n';

import { latestReleaseFor } from './app-changelog';
import { readVersionNotesState } from './previous-version';
import { ReleaseNotesPanel } from './release-notes-panel';

export interface ReleaseNotesHostProps {
  /** True once the workspace can be used and nothing failed on the way there. */
  ready: boolean;
}

export interface ReleaseNotesController {
  /**
   * Opens the panel from a standing entry, outside the launch announcement.
   * `origin` is the entry itself: it gets focus back when the panel closes.
   */
  open(origin?: HTMLElement | null): void;
}

/**
 * Announces this build's notes once, on the first launch after a version
 * change. The stored version is read at mount and never again: showing the
 * panel records the current version, so a later read would erase the very
 * value this launch is meant to name.
 *
 * The standing entry opens this same panel through the same state, so the two
 * entries can never disagree about what is showing or about what was seen.
 */
export const ReleaseNotesHost = memo(forwardRef<ReleaseNotesController, ReleaseNotesHostProps>(
  function ReleaseNotesHost({ ready }, ref) {
    const [launch] = useState(() => readVersionNotesState());
    const [open, setOpen] = useState(false);
    const [origin, setOrigin] = useState<HTMLElement | null>(null);
    // One announcement per mount, and only until the notes have been shown by
    // either entry. Without this, a failure that the runtime reports and later
    // clears would flip `ready` back and forth and announce again after the user
    // had already dismissed the panel.
    const announcePending = useRef(true);
    const show = useCallback(() => {
      announcePending.current = false;
      setOpen(true);
    }, []);
    const showFrom = useCallback((entry?: HTMLElement | null) => {
      setOrigin(entry ?? null);
      show();
    }, [show]);
    useImperativeHandle(ref, () => ({ open: showFrom }), [showFrom]);

    useEffect(() => {
      if (!ready || !launch.announce || !announcePending.current) return;
      // A task boundary keeps the dialog off the frame that first shows the
      // workspace, so the app is visibly usable before it is covered. The flag is
      // consumed here rather than when scheduling: StrictMode clears this timer
      // between its double invocation, and a flag set at schedule time would then
      // suppress the only announcement.
      const timer = setTimeout(show, 0);
      return () => clearTimeout(timer);
    }, [ready, launch.announce, show]);

    // A removed entry falls back to the primitive's own resolution rather than
    // focusing a detached node. The announcement has no entry, so it keeps the
    // default.
    const finalFocus = origin ? () => (origin.isConnected ? origin : null) : undefined;
    return <ReleaseNotesPanel
      finalFocus={finalFocus}
      open={open}
      release={latestReleaseFor(currentLocale())}
      previousVersion={launch.previousVersion}
      onOpenChange={setOpen}
    />;
  },
));
