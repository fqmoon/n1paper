// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { t } from '@/i18n/i18n';
import type { TextMessageKey } from '@/i18n/messages';
import type { PrimaryPanModifier } from '@/input/canvas-input';
import type { SettingLabelKey } from '@/settings/setting-labels';

/**
 * One token of an input, as a key cap the reader presses. Interface copy such as
 * 鼠标左键 comes from the dictionary; a cap like `Z`, `Shift` or `⌘` is printed on
 * the keyboard in that same spelling in every language, so it is written here
 * once and never translated.
 */
export type GuideToken = { message: TextMessageKey } | { text: string };

/** How a token is drawn: its own copy, or the cap as printed. */
export function tokenText(token: GuideToken): string {
  return 'message' in token ? t(token.message) : token.text;
}

/**
 * One way of expressing an intent. The tokens are pressed in order; the panel
 * joins them with "+".
 */
export interface GuideInput {
  keys: readonly GuideToken[];
  /**
   * The setting this input depends on, and the position it has to be in.
   *
   * The position cannot be dropped in favour of "this switch matters": a
   * single-finger drag *writes* while finger drawing is on and *pans* while it
   * is off, so the same gesture appears under two intents with the two opposite
   * markers. Neither line describes the current state — the panel never reads
   * the switch.
   */
  setting?: GuideSetting;
}

/** A setting that changes one input, and the position it has to be in. */
export interface GuideSetting {
  name: SettingLabelKey;
  /** True when the input needs the switch on, false when it needs it off. */
  on: boolean;
}

/** An intent and every way to express it, one per line. */
export interface GuideIntent {
  name: TextMessageKey;
  inputs: readonly GuideInput[];
}

/**
 * What this build answers to, as a manual — intent on the left, inputs on the
 * right, two columns and no sentences. It describes capability rather than
 * promise: three inputs carry a setting's name because a switch changes them,
 * and the guide never reads that switch, so it cannot and does not claim the
 * current state.
 *
 * The bindings live where they are dispatched; a change to one starts from
 * there, not from this list: device intents in `input/canvas-input`,
 * hold-to-erase and the two-pointer gesture in `input/interaction-machine`,
 * undo/redo keys and mouse side buttons in `app-runtime`.
 *
 * The platform modifier is not chosen here: it comes from the same detection the
 * Canvas uses, so the guide cannot name a key the Canvas does not listen for.
 */
export function guideIntents(primary: PrimaryPanModifier): readonly GuideIntent[] {
  const modifier: GuideToken = { text: primary === 'meta' ? '⌘' : 'Ctrl' };
  return [
    {
      name: 'guide.intent.write',
      inputs: [
        { keys: [{ message: 'guide.input.leftMouse' }] },
        { keys: [{ message: 'guide.input.stylus' }] },
        { keys: [{ message: 'guide.input.oneFingerDrag' }], setting: { name: 'fingerDrawing', on: true } },
      ],
    },
    {
      name: 'guide.intent.erase',
      inputs: [
        { keys: [{ message: 'guide.input.rightMouse' }] },
        { keys: [{ message: 'guide.input.holdStill' }], setting: { name: 'holdToErase', on: true } },
      ],
    },
    {
      name: 'guide.intent.pan',
      inputs: [
        { keys: [{ message: 'guide.input.space' }, { message: 'guide.input.drag' }] },
        { keys: [modifier, { message: 'guide.input.drag' }] },
        { keys: [{ message: 'guide.input.middleMouse' }, { message: 'guide.input.drag' }] },
        // Touch has two pans. The finger one only pans while finger drawing is
        // off, so it carries that position; two fingers leave the tool alone and
        // move the view whichever way the switch sits, so it carries nothing.
        { keys: [{ message: 'guide.input.oneFingerDrag' }], setting: { name: 'fingerDrawing', on: false } },
        { keys: [{ message: 'guide.input.twoFingerDrag' }] },
      ],
    },
    {
      name: 'guide.intent.zoom',
      inputs: [
        { keys: [{ message: 'guide.input.wheel' }] },
        { keys: [{ message: 'guide.input.twoFingerDrag' }] },
      ],
    },
    {
      name: 'guide.intent.undo',
      inputs: [
        { keys: [modifier, { text: 'Z' }] },
        { keys: [{ message: 'guide.input.mouseBack' }] },
      ],
    },
    {
      name: 'guide.intent.redo',
      inputs: [
        { keys: [modifier, { text: 'Shift' }, { text: 'Z' }] },
        { keys: [{ message: 'guide.input.mouseForward' }] },
      ],
    },
  ];
}
