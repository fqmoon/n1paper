// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { AppLocale } from './locale';

export interface LocaleSwitchDeps {
  /** Ends the stroke in progress, so the save below is not deferred by it. */
  endActiveStroke(): void;
  /** Resolves once everything unsaved has been written; rejects when it could not be. */
  flush(): Promise<void>;
  save(locale: AppLocale): void;
  reload(): void;
}

/**
 * Persisting the choice and reloading into it.
 *
 * The order is the whole point. A stroke in progress defers the save, and a
 * deferred save never settles, so the stroke ends first. The page then waits for
 * the save to finish before it writes the preference: reloading first would let
 * the unload guard decide, which means a browser prompt and, if the reader
 * accepts it, lost strokes. A failed save therefore leaves the preference
 * alone and never reloads; the caller shows why.
 */
export async function switchLocale(next: AppLocale, deps: LocaleSwitchDeps): Promise<void> {
  deps.endActiveStroke();
  await deps.flush();
  deps.save(next);
  deps.reload();
}

/** The autosave session the switch has to drain; absent until a Paper is bound. */
export interface LocaleSwitchSession {
  flush(): Promise<void>;
}

export interface AppLocaleSwitchContext {
  /** The runtime's autosave, or nothing when no Paper is open yet. */
  session: LocaleSwitchSession | null;
  endActiveStroke(): void;
  save(locale: AppLocale): void;
  reload(): void;
}

/**
 * The App's binding of the switch. It exists as its own function so the part the
 * composition root gets wrong — which session is drained, and whether its failure
 * reaches the caller — is testable without booting a GPU-backed App.
 */
export function switchAppLocale(next: AppLocale, context: AppLocaleSwitchContext): Promise<void> {
  return switchLocale(next, {
    endActiveStroke: context.endActiveStroke,
    flush: () => context.session?.flush() ?? Promise.resolve(),
    save: context.save,
    reload: context.reload,
  });
}
