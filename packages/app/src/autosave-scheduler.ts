// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const AUTO_SAVE_DELAY = 3000;

interface FlushWaiter {
    generation: number;
    resolve: () => void;
    reject: (reason?: unknown) => void;
}

type SaveResult = 'saved' | 'deferred';

interface AutosaveSchedulerOptions {
    saveCurrentPaper: () => Promise<SaveResult | void>;
    showError: (message: string) => void;
    delay?: number;
}

type UnsavedChangesListener = (hasUnsavedChanges: boolean) => void;

/** Serialize browser PAPER writes requested by change events and forced flushes. */
export class AutosaveScheduler {
    private readonly _saveCurrentPaper: () => Promise<SaveResult | void>;
    private readonly _showError: (message: string) => void;
    private readonly _delay: number;
    private _saveTimer: ReturnType<typeof setTimeout> | null = null;
    private _saveRunning = false;
    private _savePending = false;
    private _immediatePending = false;
    private _generation = 0;
    private _savedGeneration = 0;
    private _flushWaiters: FlushWaiter[] = [];
    private _idleWaiters: (() => void)[] = [];
    private _unsavedChangesListeners = new Set<UnsavedChangesListener>();

    constructor({
        saveCurrentPaper,
        showError,
        delay = AUTO_SAVE_DELAY,
    }: AutosaveSchedulerOptions) {
        this._saveCurrentPaper = saveCurrentPaper;
        this._showError = showError;
        this._delay = delay;
    }

    requestAutoSave(): void {
        this._requestSave(false);
    }

    /** Discard debounced changes without interrupting an active write. */
    discardPending(): void {
        this._clearTimer();
        if (!this._immediatePending) this._savePending = false;
        this._savedGeneration = this._generation;
        this._notifyUnsavedChanges();
    }

    /** Wait until no write is running or pending without changing scheduler state. */
    waitForIdle(): Promise<void> {
        if (!this._saveRunning && !this._savePending) return Promise.resolve();
        return new Promise((resolve) => this._idleWaiters.push(resolve));
    }

    get hasUnsavedChanges(): boolean {
        return this._savedGeneration < this._generation;
    }

    subscribeUnsavedChanges(listener: UnsavedChangesListener): () => void {
        this._unsavedChangesListeners.add(listener);
        listener(this.hasUnsavedChanges);
        return () => this._unsavedChangesListeners.delete(listener);
    }

    requestImmediateSave(): void {
        this._requestSave(true, false);
    }

    /** Immediately persist all currently unsaved changes. */
    flush(): Promise<void> {
        if (!this.hasUnsavedChanges && !this._saveRunning) return Promise.resolve();
        const generation = this._requestSave(true, false);
        return new Promise((resolve, reject) => {
            this._flushWaiters.push({ generation, resolve, reject });
        });
    }

    private _requestSave(immediate: boolean, createsGeneration = true): number {
        if (createsGeneration) {
            this._generation += 1;
            this._savePending = true;
            this._notifyUnsavedChanges();
        }
        if (immediate) {
            if (!this.hasUnsavedChanges) return this._generation;
            this._immediatePending = true;
            this._clearTimer();
            if (!this._saveRunning) {
                this._savePending = true;
                void this._flush();
            }
        } else if (createsGeneration) {
            this._schedule();
        }
        return this._generation;
    }

    private _clearTimer(): void {
        if (this._saveTimer !== null) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
    }

    private _schedule(): void {
        this._clearTimer();
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            void this._flush();
        }, this._delay);
    }

    private _notifyUnsavedChanges(): void {
        const hasUnsavedChanges = this.hasUnsavedChanges;
        for (const listener of this._unsavedChangesListeners) listener(hasUnsavedChanges);
    }

    private _settleFlushWaiters(generation: number, error: Error | null): boolean {
        let settled = false;
        const remaining: FlushWaiter[] = [];
        for (const waiter of this._flushWaiters) {
            if (waiter.generation <= generation) {
                settled = true;
                if (error) waiter.reject(error);
                else waiter.resolve();
            } else {
                remaining.push(waiter);
            }
        }
        this._flushWaiters = remaining;
        return settled;
    }

    private _settleIdleWaiters(): void {
        if (this._saveRunning || this._savePending) return;
        const waiters = this._idleWaiters;
        this._idleWaiters = [];
        for (const resolve of waiters) resolve();
    }

    private async _flush(): Promise<void> {
        if (this._saveRunning || !this._savePending) return;

        this._savePending = false;
        this._immediatePending = false;
        this._saveRunning = true;
        const generation = this._generation;
        let error: Error | null = null;

        try {
            const result = await this._saveCurrentPaper();
            if (result === 'deferred') {
                this._savePending = true;
                this._immediatePending = false;
                return;
            }
            this._savedGeneration = Math.max(this._savedGeneration, generation);
        } catch (caught) {
            error = caught instanceof Error ? caught : new Error(String(caught));
        } finally {
            this._saveRunning = false;
            this._notifyUnsavedChanges();
            const flushWaiterSettled = error ? this._settleFlushWaiters(generation, error) : false;

            if (error && !flushWaiterSettled) {
                this._showError(error.message);
            }

            if (this._savePending) {
                if (this._immediatePending) {
                    void this._flush();
                } else {
                    this._schedule();
                }
            } else {
                this._immediatePending = false;
                if (!error) this._settleFlushWaiters(generation, null);
            }
            this._settleIdleWaiters();
        }
    }
}
