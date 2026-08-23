// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const AUTO_SAVE_DELAY = 3000;

/**
 * @typedef {object} ManualSaveWaiter
 * @property {number} generation
 * @property {() => void} resolve
 * @property {(reason?: unknown) => void} reject
 */

/** Serialize browser PAPER writes requested by change events and manual saves. */
export class AutosaveScheduler {
    /**
     * @param {object} options
     * @param {() => Promise<void>} options.saveCurrentPaper
     * @param {(message: string) => void} options.showError
     * @param {number} [options.delay]
     */
    constructor({
        saveCurrentPaper,
        showError,
        delay = AUTO_SAVE_DELAY,
    }) {
        /** @type {() => Promise<void>} */
        this._saveCurrentPaper = saveCurrentPaper;
        /** @type {(message: string) => void} */
        this._showError = showError;
        /** @type {number} */
        this._delay = delay;

        /** @type {ReturnType<typeof setTimeout> | null} */
        this._saveTimer = null;
        /** @type {boolean} */
        this._saveRunning = false;
        /** @type {boolean} */
        this._savePending = false;
        /** @type {boolean} */
        this._immediatePending = false;
        /** @type {number} */
        this._generation = 0;
        /** @type {ManualSaveWaiter[]} */
        this._manualWaiters = [];
    }

    /** @returns {void} */
    requestAutoSave() {
        this._requestSave(false);
    }

    /** @returns {Promise<void>} */
    requestManualSave() {
        const generation = this._requestSave(true);
        return new Promise((resolve, reject) => {
            this._manualWaiters.push({ generation, resolve, reject });
        });
    }

    /** @returns {Promise<void>} */
    flush() {
        if (!this._savePending && !this._saveRunning) return Promise.resolve();
        return this.requestManualSave();
    }

    /** @param {boolean} immediate @returns {number} */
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

    /** @returns {void} */
    _clearTimer() {
        if (this._saveTimer !== null) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
    }

    /** @returns {void} */
    _schedule() {
        this._clearTimer();
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            void this._flush();
        }, this._delay);
    }

    /**
     * @param {number} generation
     * @param {Error | null} error
     * @returns {boolean}
     */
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

    /** @returns {Promise<void>} */
    async _flush() {
        if (this._saveRunning || !this._savePending) return;

        this._savePending = false;
        this._immediatePending = false;
        this._saveRunning = true;
        const generation = this._generation;
        let error = null;

        try {
            await this._saveCurrentPaper();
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
