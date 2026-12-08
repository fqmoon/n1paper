// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { APP_VERSION } from '../app-version';
import { getDefaultStorage, type AppSettingsStorage } from '../settings/app-settings';

/**
 * The version whose notes the user has already been shown. It is written when
 * the panel is displayed, so its only reader is the launch decision: a build
 * that differs from it has news, a build that equals it has none.
 *
 * It is intentionally not a flag — "已经弹过" would be a second source of truth
 * for the same fact, and the two could disagree after a failed write.
 */
export const RELEASE_NOTES_VERSION_STORAGE_KEY = 'n1paper.app.release-notes-version';

/** The same shape the build injects: three numbers, optional prerelease/build. */
const VERSION_SHAPE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export interface VersionNotesState {
    /** Whether this launch should open the panel by itself. */
    readonly announce: boolean;
    /** The version to name as "之前用的是 …", or null when there is nothing valid to name. */
    readonly previousVersion: string | null;
}

export interface VersionNotesOptions {
    current?: string;
    storage?: AppSettingsStorage | null;
}

/**
 * One reading of the stored value answers both questions the panel asks:
 * whether to open on launch, and whether to name the previous version. Keeping
 * them in one function is what stops the two from drifting apart — the only
 * case they disagree is an absent or unusable value, which still announces.
 */
export function readVersionNotesState({
    current = APP_VERSION,
    storage = getDefaultStorage(),
}: VersionNotesOptions = {}): VersionNotesState {
    let stored: string | null = null;
    try {
        stored = storage?.getItem(RELEASE_NOTES_VERSION_STORAGE_KEY) ?? null;
    } catch {
        // A preference storage failure must not suppress the panel.
        stored = null;
    }
    if (stored === null || !VERSION_SHAPE.test(stored)) return { announce: true, previousVersion: null };
    return stored === current ? { announce: false, previousVersion: null } : { announce: true, previousVersion: stored };
}

/** Records that the notes of this build have been shown; best effort. */
export function markVersionSeen({ current = APP_VERSION, storage = getDefaultStorage() }: VersionNotesOptions = {}): void {
    if (!storage) return;
    try {
        storage.setItem(RELEASE_NOTES_VERSION_STORAGE_KEY, current);
    } catch {
        // Losing the record only means the panel opens again next launch.
    }
}
