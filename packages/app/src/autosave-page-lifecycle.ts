// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

interface AutosaveLifecycleScheduler {
  readonly hasUnsavedChanges: boolean;
  requestImmediateSave(): void;
  subscribeUnsavedChanges(listener: (hasUnsavedChanges: boolean) => void): () => void;
}

interface ShaderDraftLifecycle {
  readonly hasUnsavedChanges: boolean;
  subscribeUnsavedChanges(listener: (hasUnsavedChanges: boolean) => void): () => void;
}

/** Install browser lifecycle fallbacks for pending autosaves. */
export function installAutosavePageLifecycle(
  autosave: AutosaveLifecycleScheduler,
  endActiveStroke: () => void = () => {},
  documentTarget: Document = document,
  windowTarget: Window = window,
  shaderDraft?: ShaderDraftLifecycle,
): () => void {
  let beforeUnloadRegistered = false;
  const hasUnsavedChanges = () => autosave.hasUnsavedChanges || Boolean(shaderDraft?.hasUnsavedChanges);
  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    endActiveStroke();
    if (autosave.hasUnsavedChanges) autosave.requestImmediateSave();
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = true;
  };
  const syncBeforeUnload = () => {
    const shouldRegister = hasUnsavedChanges();
    if (shouldRegister === beforeUnloadRegistered) return;
    beforeUnloadRegistered = shouldRegister;
    if (shouldRegister) windowTarget.addEventListener('beforeunload', handleBeforeUnload);
    else windowTarget.removeEventListener('beforeunload', handleBeforeUnload);
  };
  const handleVisibilityChange = () => {
    if (documentTarget.visibilityState === 'hidden') {
      endActiveStroke();
      autosave.requestImmediateSave();
    }
  };
  const handlePageHide = () => {
    endActiveStroke();
    autosave.requestImmediateSave();
  };

  const unsubscribeAutosave = autosave.subscribeUnsavedChanges(syncBeforeUnload);
  const unsubscribeShaderDraft = shaderDraft?.subscribeUnsavedChanges(syncBeforeUnload);
  documentTarget.addEventListener('visibilitychange', handleVisibilityChange);
  windowTarget.addEventListener('pagehide', handlePageHide);
  return () => {
    unsubscribeAutosave();
    unsubscribeShaderDraft?.();
    documentTarget.removeEventListener('visibilitychange', handleVisibilityChange);
    windowTarget.removeEventListener('pagehide', handlePageHide);
    if (beforeUnloadRegistered) windowTarget.removeEventListener('beforeunload', handleBeforeUnload);
  };
}
