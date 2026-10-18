// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import './components/feedback/Feedback.css';
import { STATUS_CLASS, STATUS_FADING_CLASS, STATUS_VISIBLE_CLASS } from './components/feedback/feedback-classes';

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

/**
 * Render PAPER persistence status events in the shared Status presentation.
 * It is intentionally a DOM presenter: save status is event-driven, not React state.
 */
export class PaperStatusPanel {
    private readonly _element: HTMLElement;
    private readonly _eventTarget: EventTarget;
    private readonly _onStatus: (event: Event) => void;
    private _completionTimer: ReturnType<typeof setTimeout> | null = null;
    private _fadeTimer: ReturnType<typeof setTimeout> | null = null;
    private _destroyed = false;

    constructor(element: HTMLElement, eventTarget: EventTarget) {
        this._element = element;
        this._eventTarget = eventTarget;
        this._element.classList.add(STATUS_CLASS);
        this._onStatus = (event) => {
            if (this._destroyed) return;
            this._handleStatus((event as CustomEvent<PaperStatusDetail>).detail);
        };
        eventTarget.addEventListener(PAPER_STATUS_EVENT, this._onStatus);
    }

    /** Release the event subscription and any pending timers. */
    destroy(): void {
        if (this._destroyed) return;
        this._destroyed = true;
        this._eventTarget.removeEventListener(PAPER_STATUS_EVENT, this._onStatus);
        this._clearTimers();
        this._element.classList.remove(STATUS_CLASS, STATUS_VISIBLE_CLASS, STATUS_FADING_CLASS);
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
        this._element.classList.remove(STATUS_FADING_CLASS);
        this._element.classList.add(STATUS_VISIBLE_CLASS);
    }

    private _fadeOut(): void {
        this._element.classList.remove(STATUS_VISIBLE_CLASS);
        this._element.classList.add(STATUS_FADING_CLASS);
        this._fadeTimer = setTimeout(() => {
            this._element.classList.remove(STATUS_FADING_CLASS);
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
