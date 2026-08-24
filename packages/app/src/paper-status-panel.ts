// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const PAPER_STATUS_EVENT = 'paperstatuschange';

type PaperStatusOperation = 'save' | 'load';
type PaperStatusState = 'running' | 'complete' | 'failed';

export interface PaperStatusDetail {
    operation: PaperStatusOperation;
    state: PaperStatusState;
}

export function dispatchPaperStatus(target: EventTarget, detail: PaperStatusDetail): void {
    target.dispatchEvent(new CustomEvent(PAPER_STATUS_EVENT, { detail }));
}

const STATUS_TEXT: Record<PaperStatusOperation, { running: string; complete: string }> = {
    save: { running: '正在保存…', complete: '已保存' },
    load: { running: '正在加载…', complete: '已加载' },
};

/** Render PAPER persistence status events in a corner panel. */
export class PaperStatusPanel {
    private readonly _element: HTMLElement;
    private _completionTimer: ReturnType<typeof setTimeout> | null = null;
    private _fadeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(element: HTMLElement, eventTarget: EventTarget) {
        this._element = element;
        eventTarget.addEventListener(PAPER_STATUS_EVENT, (event) => {
            this._handleStatus((event as CustomEvent<PaperStatusDetail>).detail);
        });
    }

    private _clearTimers(): void {
        if (this._completionTimer !== null) clearTimeout(this._completionTimer);
        if (this._fadeTimer !== null) clearTimeout(this._fadeTimer);
        this._completionTimer = null;
        this._fadeTimer = null;
    }

    private _show(text: string): void {
        this._clearTimers();
        this._element.textContent = text;
        this._element.classList.remove('is-fading');
        this._element.classList.add('is-visible');
    }

    private _fadeOut(): void {
        this._element.classList.remove('is-visible');
        this._element.classList.add('is-fading');
        this._fadeTimer = setTimeout(() => {
            this._element.classList.remove('is-fading');
            this._fadeTimer = null;
        }, 180);
    }

    private _handleStatus({ operation, state }: PaperStatusDetail): void {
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
