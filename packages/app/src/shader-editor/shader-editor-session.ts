// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useRef, useSyncExternalStore } from 'react';

import type { ShaderTarget } from './contracts';

export interface ShaderEditorSessionSnapshot {
  target: ShaderTarget | null;
  draft: string;
  committedSource: string;
}

/**
 * The value handed to the shared template library. It intentionally contains
 * no editor/session identity: saving a template is a snapshot operation, not
 * an update to the current Brush Material.
 */
export interface ShaderTemplateSnapshot {
  readonly shaderSource: string;
  readonly shaderApiVersion: number;
}

/** Capture an immutable, standalone template value at the point of activation. */
export function createShaderTemplateSnapshot(shaderSource: string, shaderApiVersion: number): ShaderTemplateSnapshot {
  return Object.freeze({ shaderSource, shaderApiVersion });
}

export interface ShaderEditorSessionOptions {
  onApply?(source: string, target: ShaderTarget): void | Promise<void>;
  onSaveTemplate?(snapshot: ShaderTemplateSnapshot): void;
  /**
   * Synchronous host policy; dirty closes are rejected when no policy is
   * supplied. The host owns the words it puts in front of the reader, because
   * the confirmation it shows is its own dialog, not this session's.
   */
  confirmDiscard?(): boolean;
}

/** Owns the lifetime and dirty policy of one modal Shader Editor session. */
export class ShaderEditorSession {
  private options: ShaderEditorSessionOptions;
  private listeners = new Set<() => void>();
  private sessionToken: object | null = null;
  private snapshot: ShaderEditorSessionSnapshot = {
    target: null,
    draft: '',
    committedSource: '',
  };

  constructor(options: ShaderEditorSessionOptions) {
    this.options = options;
  }

  updateOptions(options: ShaderEditorSessionOptions) {
    this.options = options;
  }

  getSnapshot = () => this.snapshot;

  getTarget = () => this.snapshot.target;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get hasUnsavedChanges() {
    return this.isDirty();
  }

  subscribeUnsavedChanges(listener: (hasUnsavedChanges: boolean) => void) {
    const notify = () => listener(this.isDirty());
    const unsubscribe = this.subscribe(notify);
    notify();
    return unsubscribe;
  }

  isDirty() {
    return this.snapshot.target !== null && this.snapshot.draft !== this.snapshot.committedSource;
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private setSnapshot(changes: Partial<ShaderEditorSessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...changes };
    this.notify();
  }

  private confirmDiscard() {
    return this.options.confirmDiscard?.() ?? false;
  }

  /** Close the window without prompting, for invalidated external sessions. */
  discard = () => {
    this.sessionToken = null;
    this.setSnapshot({ target: null, draft: '', committedSource: '' });
  };

  /** Close the window, asking before dropping an unapplied draft. */
  requestClose = () => {
    if (!this.snapshot.target) return true;
    if (this.isDirty() && !this.confirmDiscard()) return false;
    this.sessionToken = null;
    this.setSnapshot({ target: null, draft: '', committedSource: '' });
    return true;
  };

  /** Open a session. Its target remains fixed until the modal is closed. */
  open = (target: ShaderTarget, committedSource: string) => {
    const current = this.snapshot.target;
    if (current) return current.paperId === target.paperId && current.layerId === target.layerId;
    this.sessionToken = {};
    this.setSnapshot({ target, draft: committedSource, committedSource });
    return true;
  };

  changeDraft = (draft: string) => {
    if (!this.snapshot.target) return;
    this.setSnapshot({ draft });
  };

  /** Synchronize an open session with the externally committed source. */
  reset = (source: string) => {
    if (!this.snapshot.target || !this.sessionToken) return;
    this.setSnapshot({ draft: source, committedSource: source });
  };

  apply = (source: string): Promise<void> => {
    const target = this.snapshot.target;
    const sessionToken = this.sessionToken;
    if (!target || !sessionToken) return Promise.resolve();

    let applyResult: void | Promise<void>;
    try {
      applyResult = this.options.onApply?.(source, target);
    } catch (error) {
      return Promise.reject(error);
    }

    const commit = () => {
      if (this.snapshot.target !== target || this.sessionToken !== sessionToken) return;
      this.setSnapshot({ draft: source, committedSource: source });
    };

    if (applyResult === undefined) {
      commit();
      return Promise.resolve();
    }
    return Promise.resolve(applyResult).then(commit);
  };

  /**
   * Capture the current draft before handing control to the name flow. The
   * callback receives a frozen value, so edits made while it asks for a name
   * cannot alter the template that will eventually be created.
   */
  saveAsTemplate = (shaderApiVersion: number): ShaderTemplateSnapshot | null => {
    if (!this.snapshot.target || !this.sessionToken) return null;
    const snapshot = createShaderTemplateSnapshot(this.snapshot.draft, shaderApiVersion);
    this.options.onSaveTemplate?.(snapshot);
    return snapshot;
  };

}

export function useShaderEditorSession(options: ShaderEditorSessionOptions, suppliedSession?: ShaderEditorSession) {
  const sessionRef = useRef<ShaderEditorSession | null>(null);
  if (!suppliedSession && !sessionRef.current) sessionRef.current = new ShaderEditorSession(options);
  const session = suppliedSession ?? sessionRef.current!;
  session.updateOptions(options);
  // The host tracks only session opening/closing; draft subscriptions belong
  // to the editor so keystrokes cannot render the rest of the application.
  const target = useSyncExternalStore(session.subscribe, session.getTarget, session.getTarget);
  return { session, target };
}
