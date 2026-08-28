// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

interface AutosaveLifecycleScheduler {
  readonly hasUnsavedChanges: boolean;
  requestImmediateSave(): void;
  subscribeUnsavedChanges(listener: (hasUnsavedChanges: boolean) => void): () => void;
}

/** Install browser lifecycle fallbacks for pending autosaves. */
export function installAutosavePageLifecycle(
  autosave: AutosaveLifecycleScheduler,
  endActiveStroke: () => void = () => {},
  documentTarget: Document = document,
  windowTarget: Window = window,
): () => void {
  let beforeUnloadRegistered = false;
  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    endActiveStroke();
    if (!autosave.hasUnsavedChanges) return;
    autosave.requestImmediateSave();
    event.preventDefault();
    event.returnValue = true;
  };
  const syncBeforeUnload = (hasUnsavedChanges: boolean) => {
    if (hasUnsavedChanges === beforeUnloadRegistered) return;
    beforeUnloadRegistered = hasUnsavedChanges;
    if (hasUnsavedChanges) windowTarget.addEventListener('beforeunload', handleBeforeUnload);
    else windowTarget.removeEventListener('beforeunload', handleBeforeUnload);
  };
  const handleVisibilityChange = () => {
    if (documentTarget.visibilityState === 'hidden') {
      endActiveStroke();
      autosave.requestImmediateSave();
    }
  };

  const unsubscribe = autosave.subscribeUnsavedChanges(syncBeforeUnload);
  documentTarget.addEventListener('visibilitychange', handleVisibilityChange);
  return () => {
    unsubscribe();
    documentTarget.removeEventListener('visibilitychange', handleVisibilityChange);
    if (beforeUnloadRegistered) windowTarget.removeEventListener('beforeunload', handleBeforeUnload);
  };
}
