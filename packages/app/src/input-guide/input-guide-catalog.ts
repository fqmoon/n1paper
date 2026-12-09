// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { PrimaryPanModifier } from '@/input/canvas-input';
import type { SettingLabelKey } from '@/settings/setting-labels';

/**
 * One way of expressing an intent. The tokens are pressed in order; the panel
 * joins them with "+".
 */
export interface GuideInput {
  keys: readonly string[];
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
  name: string;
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
  const modifier = primary === 'meta' ? '⌘' : 'Ctrl';
  return [
    {
      name: '书写',
      inputs: [
        { keys: ['鼠标左键'] },
        { keys: ['手写笔'] },
        { keys: ['单指拖动'], setting: { name: 'fingerDrawing', on: true } },
      ],
    },
    {
      name: '擦除',
      inputs: [
        { keys: ['鼠标右键'] },
        { keys: ['按住不动'], setting: { name: 'holdToErase', on: true } },
      ],
    },
    {
      name: '平移',
      inputs: [
        { keys: ['空格', '拖动'] },
        { keys: [modifier, '拖动'] },
        { keys: ['鼠标中键', '拖动'] },
        // Touch has two pans. The finger one only pans while finger drawing is
        // off, so it carries that position; two fingers leave the tool alone and
        // move the view whichever way the switch sits, so it carries nothing.
        { keys: ['单指拖动'], setting: { name: 'fingerDrawing', on: false } },
        { keys: ['双指拖动'] },
      ],
    },
    {
      name: '缩放',
      inputs: [
        { keys: ['鼠标滚轮'] },
        { keys: ['双指拖动'] },
      ],
    },
    {
      name: '撤销',
      inputs: [
        { keys: [modifier, 'Z'] },
        { keys: ['鼠标后退键'] },
      ],
    },
    {
      name: '重做',
      inputs: [
        { keys: [modifier, 'Shift', 'Z'] },
        { keys: ['鼠标前进键'] },
      ],
    },
  ];
}
