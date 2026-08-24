// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const AUTO_SAVE_DELAY = 3000;

interface ManualSaveWaiter {
    generation: number;
    resolve: () => void;
    reject: (reason?: unknown) => void;
}

interface AutosaveSchedulerOptions {
    saveCurrentPaper: () => Promise<void>;
    showError: (message: string) => void;
    delay?: number;
}

/** Serialize browser PAPER writes requested by change events and manual saves. */
export class AutosaveScheduler {
    private readonly _saveCurrentPaper: () => Promise<void>;
    private readonly _showError: (message: string) => void;
    private readonly _delay: number;
    private _saveTimer: ReturnType<typeof setTimeout> | null = null;
    private _saveRunning = false;
    private _savePending = false;
    private _immediatePending = false;
    private _generation = 0;
    private _manualWaiters: ManualSaveWaiter[] = [];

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

    requestManualSave(): Promise<void> {
        const generation = this._requestSave(true);
        return new Promise((resolve, reject) => {
            this._manualWaiters.push({ generation, resolve, reject });
        });
    }

    flush(): Promise<void> {
        if (!this._savePending && !this._saveRunning) return Promise.resolve();
        return this.requestManualSave();
    }

    private _requestSave(immediate: boolean): number {
        this._generation += 1;
        this._savePending = true;
        if (immediate) {
            this._immediatePending = true;
            this._clearTimer();
            void this._flush();
        } else {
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

    private _settleManualWaiters(generation: number, error: Error | null): boolean {
        let settled = false;
        const remaining: ManualSaveWaiter[] = [];
        for (const waiter of this._manualWaiters) {
            if (waiter.generation <= generation) {
                settled = true;
                if (error) waiter.reject(error);
                else waiter.resolve();
            } else {
                remaining.push(waiter);
            }
        }
        this._manualWaiters = remaining;
        return settled;
    }

    private async _flush(): Promise<void> {
        if (this._saveRunning || !this._savePending) return;

        this._savePending = false;
        this._immediatePending = false;
        this._saveRunning = true;
        const generation = this._generation;
        let error: Error | null = null;

        try {
            await this._saveCurrentPaper();
        } catch (caught) {
            error = caught instanceof Error ? caught : new Error(String(caught));
        } finally {
            this._saveRunning = false;
            const manualWaiterSettled = this._settleManualWaiters(generation, error);

            if (error && !manualWaiterSettled) {
                this._showError(error.message);
            }

            if (this._savePending) {
                if (this._immediatePending) {
                    void this._flush();
                } else {
                    this._schedule();
                }
            }
        }
    }
}
