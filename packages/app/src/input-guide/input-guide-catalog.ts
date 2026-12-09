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
   * The setting this input depends on. The panel names it but never reads its
   * value, so the line stays put whether the switch is on or off.
   */
  setting?: SettingLabelKey;
}

/** An intent and every way to express it, one per line. */
export interface GuideIntent {
  name: string;
  inputs: readonly GuideInput[];
}

/**
 * What this build answers to, as a manual — intent on the left, inputs on the
 * right, two columns and no sentences. It describes capability rather than
 * promise: two inputs carry a setting's name because a switch changes them, and
 * the guide never reads that switch, so it cannot and does not claim the current
 * state.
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
        { keys: ['单指拖动'], setting: 'fingerDrawing' },
      ],
    },
    {
      name: '擦除',
      inputs: [
        { keys: ['鼠标右键'] },
        { keys: ['按住不动'], setting: 'holdToErase' },
      ],
    },
    {
      name: '平移',
      inputs: [
        { keys: ['空格', '拖动'] },
        { keys: [modifier, '拖动'] },
        { keys: ['鼠标中键', '拖动'] },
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
