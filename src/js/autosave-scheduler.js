// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const AUTO_SAVE_DELAY = 3000;

/** Serialize browser PAPER writes requested by change events and manual saves. */
export class AutosaveScheduler {
    constructor({ exportPaperFile, savePaperBytes, showError, delay = AUTO_SAVE_DELAY }) {
        this._exportPaperFile = exportPaperFile;
        this._savePaperBytes = savePaperBytes;
        this._showError = showError;
        this._delay = delay;

        this._saveTimer = null;
        this._saveRunning = false;
        this._savePending = false;
        this._immediatePending = false;
        this._generation = 0;
        this._manualWaiters = [];
    }

    requestAutoSave() {
        this._requestSave(false);
    }

    requestManualSave() {
        const generation = this._requestSave(true);
        return new Promise((resolve, reject) => {
            this._manualWaiters.push({ generation, resolve, reject });
        });
    }

    _requestSave(immediate) {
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

    _clearTimer() {
        if (this._saveTimer !== null) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
    }

    _schedule() {
        this._clearTimer();
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            void this._flush();
        }, this._delay);
    }

    _settleManualWaiters(generation, error) {
        let settled = false;
        const remaining = [];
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

    async _flush() {
        if (this._saveRunning || !this._savePending) return;

        this._savePending = false;
        this._immediatePending = false;
        this._saveRunning = true;
        const generation = this._generation;
        let error = null;

        try {
            await this._savePaperBytes(this._exportPaperFile());
        } catch (caught) {
            error = caught;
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
