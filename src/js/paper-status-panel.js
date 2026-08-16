// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const PAPER_STATUS_EVENT = 'paperstatuschange';

export function dispatchPaperStatus(target, detail) {
    target.dispatchEvent(new CustomEvent(PAPER_STATUS_EVENT, { detail }));
}

const STATUS_TEXT = {
    save: { running: '正在保存…', complete: '已保存' },
    load: { running: '正在加载…', complete: '已加载' },
};

/** Render PAPER persistence status events in a corner panel. */
export class PaperStatusPanel {
    constructor(element, eventTarget) {
        this._element = element;
        this._completionTimer = null;
        this._fadeTimer = null;
        eventTarget.addEventListener(PAPER_STATUS_EVENT, (event) => this._handleStatus(event.detail));
    }

    _clearTimers() {
        clearTimeout(this._completionTimer);
        clearTimeout(this._fadeTimer);
        this._completionTimer = null;
        this._fadeTimer = null;
    }

    _show(text) {
        this._clearTimers();
        this._element.textContent = text;
        this._element.classList.remove('is-fading');
        this._element.classList.add('is-visible');
    }

    _fadeOut() {
        this._element.classList.remove('is-visible');
        this._element.classList.add('is-fading');
        this._fadeTimer = setTimeout(() => {
            this._element.classList.remove('is-fading');
            this._fadeTimer = null;
        }, 180);
    }

    _handleStatus({ operation, state }) {
        if (state === 'running') {
            this._show(STATUS_TEXT[operation].running);
            return;
        }
        if (state === 'complete') {
            this._show(STATUS_TEXT[operation].complete);
            this._completionTimer = setTimeout(() => this._fadeOut(), 1000);
            return;
        }
        this._clearTimers();
        this._fadeOut();
    }
}
