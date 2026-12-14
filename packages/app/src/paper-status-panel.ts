// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import './components/feedback/Feedback.css';
import { STATUS_CLASS, STATUS_FADING_CLASS, STATUS_VISIBLE_CLASS } from './components/feedback/feedback-classes';
import { t } from './i18n/i18n';
import type { TextMessageKey } from './i18n/messages';

export const PAPER_STATUS_EVENT = 'paperstatuschange';

type PaperStatusOperation = 'save' | 'load';
type PaperStatusState = 'running' | 'complete' | 'failed';

export type PaperStatusDetail = {
    operation: PaperStatusOperation;
    state: PaperStatusState;
} | {
    operation: 'view-link';
    linked: boolean;
};

export function dispatchPaperStatus(target: EventTarget, detail: PaperStatusDetail): void {
    target.dispatchEvent(new CustomEvent(PAPER_STATUS_EVENT, { detail }));
}

/**
 * Keys rather than words: this table is built when the module is loaded, which
 * is before the language of the page is resolved. Reading happens per event.
 */
const STATUS_KEYS: Record<PaperStatusOperation, { running: TextMessageKey; complete: TextMessageKey }> = {
    save: { running: 'status.save.running', complete: 'status.save.complete' },
    load: { running: 'status.load.running', complete: 'status.load.complete' },
};

interface StatusSlot {
    element: HTMLElement;
    completionTimer: ReturnType<typeof setTimeout> | null;
    fadeTimer: ReturnType<typeof setTimeout> | null;
}

function createStatusSlot(element: HTMLElement): StatusSlot {
    element.classList.add(STATUS_CLASS);
    return { element, completionTimer: null, fadeTimer: null };
}

/**
 * Render PAPER operation status in separate persistence and view-link slots.
 * It is intentionally a DOM presenter: operation status is event-driven, not React state.
 */
export class PaperStatusPanel {
    private readonly _slots: Record<'persistence' | 'viewLink', StatusSlot>;
    private readonly _eventTarget: EventTarget;
    private readonly _onStatus: (event: Event) => void;
    private _destroyed = false;

    constructor(elements: { persistence: HTMLElement; viewLink: HTMLElement }, eventTarget: EventTarget) {
        this._slots = {
            persistence: createStatusSlot(elements.persistence),
            viewLink: createStatusSlot(elements.viewLink),
        };
        this._eventTarget = eventTarget;
        this._onStatus = (event) => {
            if (this._destroyed) return;
            this._handleStatus((event as CustomEvent<PaperStatusDetail>).detail);
        };
        eventTarget.addEventListener(PAPER_STATUS_EVENT, this._onStatus);
    }

    /** Release the event subscription and every slot's pending timers. */
    destroy(): void {
        if (this._destroyed) return;
        this._destroyed = true;
        this._eventTarget.removeEventListener(PAPER_STATUS_EVENT, this._onStatus);
        for (const slot of Object.values(this._slots)) {
            this._clearTimers(slot);
            slot.element.classList.remove(STATUS_CLASS, STATUS_VISIBLE_CLASS, STATUS_FADING_CLASS);
        }
    }

    private _clearTimers(slot: StatusSlot): void {
        if (slot.completionTimer !== null) clearTimeout(slot.completionTimer);
        if (slot.fadeTimer !== null) clearTimeout(slot.fadeTimer);
        slot.completionTimer = null;
        slot.fadeTimer = null;
    }

    private _show(slot: StatusSlot, text: string, duration?: number): void {
        this._clearTimers(slot);
        slot.element.textContent = text;
        slot.element.classList.remove(STATUS_FADING_CLASS);
        slot.element.classList.add(STATUS_VISIBLE_CLASS);
        if (duration !== undefined) {
            slot.completionTimer = setTimeout(() => this._fadeOut(slot), duration);
        }
    }

    private _fadeOut(slot: StatusSlot): void {
        slot.element.classList.remove(STATUS_VISIBLE_CLASS);
        slot.element.classList.add(STATUS_FADING_CLASS);
        slot.fadeTimer = setTimeout(() => {
            slot.element.classList.remove(STATUS_FADING_CLASS);
            slot.fadeTimer = null;
        }, 180);
    }

    private _handleStatus(detail: PaperStatusDetail): void {
        if (detail.operation === 'view-link') {
            this._show(this._slots.viewLink, t(detail.linked
                ? 'status.viewLink.linked'
                : 'status.viewLink.unlinked'), 3500);
            return;
        }
        const { operation, state } = detail;
        const slot = this._slots.persistence;
        if (state === 'running') {
            this._show(slot, t(STATUS_KEYS[operation].running));
            return;
        }
        if (state === 'complete') {
            this._show(slot, t(STATUS_KEYS[operation].complete), 1000);
            return;
        }
        this._clearTimers(slot);
        this._fadeOut(slot);
    }
}
