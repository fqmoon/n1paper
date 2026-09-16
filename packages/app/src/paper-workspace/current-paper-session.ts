// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface CurrentPaperRuntime {
  exportPaperFile(): Uint8Array;
  readonly isStrokeActive: boolean;
}

export interface CurrentPaperPersistence {
  savePaper(id: string, bytes: Uint8Array): Promise<unknown>;
}

export type CurrentPaperSessionState = 'unbound' | 'bound' | 'transitioning';
export type CurrentPaperSaveResult = 'saved' | 'deferred' | 'unavailable';

type CurrentPaperSessionListener = () => void;
type Binding = { kind: 'bound'; id: string };
type SessionState = { kind: 'unbound' | 'transitioning' } | Binding;

/** Owns the binding between the editable runtime Paper and its persisted identity. */
export class CurrentPaperSession {
  readonly #paper: CurrentPaperRuntime;
  readonly #persistence: CurrentPaperPersistence;
  readonly #listeners = new Set<CurrentPaperSessionListener>();
  #state: SessionState = { kind: 'unbound' };

  constructor({ paper, persistence }: {
    paper: CurrentPaperRuntime;
    persistence: CurrentPaperPersistence;
  }) {
    this.#paper = paper;
    this.#persistence = persistence;
  }

  get state(): CurrentPaperSessionState {
    return this.#state.kind;
  }

  get currentPaperId(): string | null {
    return this.#state.kind === 'bound' ? this.#state.id : null;
  }

  subscribe(listener: CurrentPaperSessionListener): () => void {
    this.#listeners.add(listener);
    listener();
    return () => this.#listeners.delete(listener);
  }

  bind(id: string): void {
    if (!id) throw new Error('A current Paper ID is required');
    this.#state = { kind: 'bound', id };
    this.#notify();
  }

  beginTransition(): void {
    this.#state = { kind: 'transitioning' };
    this.#notify();
  }

  unbind(): void {
    this.#state = { kind: 'unbound' };
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  /** Save only a runtime that has an explicit, stable persisted identity. */
  async saveCurrentPaper(): Promise<CurrentPaperSaveResult> {
    if (this.#state.kind !== 'bound') {
      return this.#state.kind === 'transitioning' ? 'deferred' : 'unavailable';
    }
    if (this.#paper.isStrokeActive) return 'deferred';

    // Capture both values before the first await. A later transition cannot
    // make this snapshot point at a different persisted Paper.
    const { id } = this.#state;
    const bytes = this.#paper.exportPaperFile();
    await this.#persistence.savePaper(id, bytes);
    return 'saved';
  }
}
