// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Device-agnostic bookkeeping for the Shader Pointer snapshot.
 *
 * The tracker keeps only enough state per DOM pointer to choose one stable
 * device and describe its current hover / contact state. It stores no event
 * history and is unrelated to Drawing strokes: callers feed it every DOM
 * pointer event before Drawing decides whether it cares.
 */

/** Shader device constants; unknown browser device types map to UNKNOWN. */
export const POINTER_TYPE_UNKNOWN = 0;
export const POINTER_TYPE_MOUSE = 1;
export const POINTER_TYPE_PEN = 2;
export const POINTER_TYPE_TOUCH = 3;

/** The only custom state bit: a tracked, non-contact hover. */
export const POINTER_HOVER = 1;

/** Standard primary and eraser button bits; barrel side buttons do not count as contact. */
const PEN_CONTACT_BUTTONS = 1 | 32;

export interface PointerSample {
  readonly id: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly buttons: number;
}

export interface PointerSelection {
  readonly id: number;
  readonly device: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly buttons: number;
  readonly flags: number;
}

interface Candidate {
  id: number;
  device: number;
  clientX: number;
  clientY: number;
  buttons: number;
  inside: boolean;
  captured: boolean;
  order: number;
  /**
   * Whether this pointer ever reported a position event (move, press, release).
   *
   * A `pointerenter` alone only says the engine decided the pointer arrived: for
   * a hovering pen, Chromium synthesises that enter from a default-property fake
   * mouse (type mouse, id 1, no tilt) and may never follow it with a move or a
   * matching leave. Boundary events are therefore not position evidence; such a
   * candidate stays in the table for ordering but is never published.
   */
  hasPosition: boolean;
}

export function pointerDeviceType(pointerType: string): number {
  switch (pointerType) {
    case 'mouse': return POINTER_TYPE_MOUSE;
    case 'pen': return POINTER_TYPE_PEN;
    case 'touch': return POINTER_TYPE_TOUCH;
    default: return POINTER_TYPE_UNKNOWN;
  }
}

/**
 * HOVER is set only for a trackable pointer that is still on the canvas and not
 * contacting. A mouse must have no button held; a pen must not have its tip or
 * eraser down, while its side buttons may coexist with hover. Touch never hovers.
 */
export function pointerHoverFlags(device: number, buttons: number, inside: boolean): number {
  if (!inside) return 0;
  if (device === POINTER_TYPE_MOUSE) return buttons === 0 ? POINTER_HOVER : 0;
  if (device === POINTER_TYPE_PEN) return (buttons & PEN_CONTACT_BUTTONS) === 0 ? POINTER_HOVER : 0;
  return 0;
}

function isHoverCapable(device: number): boolean {
  return device === POINTER_TYPE_MOUSE || device === POINTER_TYPE_PEN;
}

export class PointerTracker {
  private readonly _candidates = new Map<number, Candidate>();
  private _order = 0;
  private _currentId: number | null = null;

  private _upsert(sample: PointerSample, inside: boolean, hasPosition: boolean): Candidate {
    const device = pointerDeviceType(sample.pointerType);
    const existing = this._candidates.get(sample.id);
    if (existing) {
      existing.device = device;
      existing.clientX = sample.clientX;
      existing.clientY = sample.clientY;
      existing.buttons = sample.buttons;
      existing.inside = inside;
      if (hasPosition) existing.hasPosition = true;
      return existing;
    }
    const candidate: Candidate = {
      id: sample.id,
      device,
      clientX: sample.clientX,
      clientY: sample.clientY,
      buttons: sample.buttons,
      inside,
      captured: false,
      order: this._order++,
      hasPosition,
    };
    this._candidates.set(sample.id, candidate);
    return candidate;
  }

  enter(sample: PointerSample, inside: boolean): void { this._upsert(sample, inside, false); }

  move(sample: PointerSample, inside: boolean): void { this._upsert(sample, inside, true); }

  down(sample: PointerSample, inside: boolean): void { this._upsert(sample, inside, true); }

  /**
   * Records a contact end without rewriting the event's buttons: the browser's
   * bitfield is passed through as-is. Touch / unknown pointers and mouse / pen
   * that have left the canvas drop out; a mouse / pen still on the canvas stays
   * as hover (its buttons already reflect what is physically held).
   */
  up(sample: PointerSample, inside: boolean): void {
    const candidate = this._upsert(sample, inside, true);
    candidate.captured = false;
    if (!isHoverCapable(candidate.device) || !inside) this._candidates.delete(sample.id);
  }

  leave(id: number): void {
    const candidate = this._candidates.get(id);
    if (!candidate) return;
    // A captured interaction may continue to report out-of-bounds positions.
    if (candidate.captured) candidate.inside = false;
    else this._candidates.delete(id);
  }

  cancel(id: number): void { this._candidates.delete(id); }

  /**
   * Handles a lost capture that was not a normal contact release. Only an
   * already-confirmed in-canvas hover may survive; a held button is not turned
   * into hover. Callers clean up the matching Drawing interaction separately.
   */
  loseCapture(id: number): void {
    const candidate = this._candidates.get(id);
    if (!candidate) return;
    candidate.captured = false;
    if (pointerHoverFlags(candidate.device, candidate.buttons, candidate.inside) === 0) this._candidates.delete(id);
  }

  setCaptured(id: number, captured: boolean): void {
    const candidate = this._candidates.get(id);
    if (candidate) candidate.captured = captured;
  }

  /**
   * Force-ends interactions, keeping only previously-confirmed in-canvas hover.
   * Pressed and touch / unknown candidates are dropped rather than revived.
   */
  endInteractions(): void {
    for (const [id, candidate] of this._candidates) {
      candidate.captured = false;
      if (pointerHoverFlags(candidate.device, candidate.buttons, candidate.inside) === 0) this._candidates.delete(id);
    }
  }

  /** Removes candidates with no current tracking evidence, e.g. after a resize. */  prune(isInside: (clientX: number, clientY: number) => boolean): void {
    for (const [id, candidate] of this._candidates) {
      if (candidate.captured) continue;
      if (!this._isEligible(candidate, isInside(candidate.clientX, candidate.clientY))) this._candidates.delete(id);
    }
  }

  clear(): void {
    this._candidates.clear();
    this._currentId = null;
  }

  /**
   * Copy up to `target.length` candidate ids into `target` and return the real
   * candidate count. Diagnostic reads only: it allocates nothing and changes no
   * state, so it is safe on the per-event publication path.
   */
  collectCandidateIds(target: number[]): number {
    let count = 0;
    for (const id of this._candidates.keys()) {
      if (count < target.length) target[count] = id;
      count += 1;
    }
    return count;
  }

  /**
   * Selects the snapshot source: a confirmed Drawing capture first, then a
   * still-trackable mouse / pen hover, then a remaining contact. Equal ranks
   * keep the currently selected id before falling back to candidate entry order.
   * `isInside` is evaluated against the current canvas rect so a resize can
   * reclassify a stationary pointer without a new event, and candidates without
   * current tracking evidence are never selected.
   */
  select(isInside: (clientX: number, clientY: number) => boolean): PointerSelection | null {
    let best: Candidate | null = null;
    for (const candidate of this._candidates.values()) {
      const inside = isInside(candidate.clientX, candidate.clientY);
      if (!this._isEligible(candidate, inside)) continue;
      if (!best) { best = candidate; continue; }
      const rank = this._rank(candidate, inside);
      const bestRank = this._rank(best, isInside(best.clientX, best.clientY));
      if (rank < bestRank) best = candidate;
      else if (rank === bestRank && candidate.id === this._currentId && best.id !== this._currentId) best = candidate;
      else if (rank === bestRank && candidate.id !== this._currentId && best.id !== this._currentId
        && candidate.order < best.order) best = candidate;
    }
    if (!best) { this._currentId = null; return null; }
    this._currentId = best.id;
    return {
      id: best.id,
      device: best.device,
      clientX: best.clientX,
      clientY: best.clientY,
      buttons: best.buttons,
      flags: pointerHoverFlags(best.device, best.buttons, isInside(best.clientX, best.clientY)),
    };
  }

  /**
   * A capture is always trackable. Otherwise the pointer must have reported a
   * position event of its own and still be on the canvas; mouse / pen may hover
   * or contact there, while touch / unknown count only while actually pressed.
   */
  private _isEligible(candidate: Candidate, inside: boolean): boolean {
    if (candidate.captured) return true;
    if (!candidate.hasPosition) return false;
    if (!inside) return false;
    if (isHoverCapable(candidate.device)) return true;
    return candidate.buttons !== 0;
  }

  private _rank(candidate: Candidate, inside: boolean): number {
    if (candidate.captured) return 0;
    if (pointerHoverFlags(candidate.device, candidate.buttons, inside) !== 0) return 1;
    return 2;
  }
}
